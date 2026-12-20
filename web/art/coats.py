import cv2, numpy as np, sys
W,H,MX,MY=1500,820,720,330
N=23; OUT=.60; CW,CH=int(1235*OUT)//2*2,int(560*OUT)//2*2; X0,Y0=95,150     # crop window in normalised space
R=np.load('norm/rump.npy'); C=np.load('norm/collar.npy'); G=np.load('norm/ground.npy'); MK=np.load('norm/marks.npy'); PT=np.load('norm/pitch.npy')
from PIL import Image,ImageDraw,ImageFont
FONT=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',210)
COATS={ # shadow, middle, light (BGR 0-1), pattern
 1:((.10,.17,.30),(.30,.47,.70),(.58,.75,.93),None),        # fawn
 2:((.018,.016,.018),(.075,.07,.072),(.30,.29,.28),None),   # black
 3:((.05,.085,.15),(.16,.26,.40),(.38,.52,.68),'brindle'),  # brindle
 4:((.33,.36,.40),(.70,.75,.79),(.95,.97,.98),'patch'),     # white with patches
 5:((.16,.145,.135),(.40,.37,.345),(.70,.67,.64),None),     # blue-grey
 6:((.045,.085,.19),(.13,.25,.50),(.33,.50,.76),None)}      # red
JACK={1:((.10,.07,.74),(1,1,1)),2:((.62,.25,.06),(1,1,1)),3:((.93,.94,.94),(.07,.06,.06)),4:((.075,.07,.07),(1,1,1)),5:((.04,.40,.93),(.07,.06,.06)),6:(None,(.10,.07,.74))}
def ss(x,a,b): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def blur(x,s): return cv2.GaussianBlur(x,(0,0),s)
def ramp(t,c):
    t=t[...,None]; a,b,d=[np.array(v,np.float32) for v in c[:3]]
    return np.where(t<.5,a+(b-a)*t*2,b+(d-b)*(t-.5)*2)
rng=np.random.default_rng(4)
stripes=blur(rng.normal(0,1,(H,W)).astype(np.float32),1)
stripes=cv2.GaussianBlur(stripes,(0,0),sigmaX=2.3,sigmaY=15); stripes/=stripes.std()
fur=cv2.GaussianBlur(rng.normal(0,1,(H,W)).astype(np.float32),(0,0),sigmaX=4.5,sigmaY=1.3); fur/=fur.std()
blotch=cv2.GaussianBlur(np.random.default_rng(9).normal(0,1,(H,W)).astype(np.float32),(0,0),20); blotch/=blotch.std()
def build(n,trap):
    p=np.load(f'norm/{n:02d}.npy'); a=p[...,3]; rgb=p[...,:3]/np.maximum(a,1e-3)[...,None]; rgb=np.clip(rgb,0,1)*(a>.02)[...,None]
    L=rgb.mean(2); a1=np.clip(a,0,1)
    # white paws, tail tip and muzzle stay as filmed; the dark coat is recoloured
    white=ss(blur(L,1.2),.34,.52)
    ax,ay=R[n]; bx,by=C[n]; ux,uy=(bx-ax),(by-ay); ln=np.hypot(ux,uy); ux/=ln; uy/=ln
    yy,xx=np.mgrid[0:H,0:W].astype(np.float32); u=((xx-ax)*ux+(yy-ay)*uy)/ln; v=(-(xx-ax)*uy+(yy-ay)*ux)
    body=ss(u,-.12,.0)*(1-ss(u,1.10,1.22))*(1-ss(v,105,150)); white=white*(1-body)             # no stray pale patches on body, neck or cheek
    grey=body*ss(blur(L,1.2),.22,.40); L=L*(1-grey)+np.minimum(L,.16)*grey                    # the filmed collar and bare chest become coat
    # roundness: how far inside the outline a point is, lit from above
    solid=(a1>.5).astype(np.uint8); dist=cv2.distanceTransform(solid,cv2.DIST_L2,5); h=np.sqrt(np.clip(dist,0,70)/70.); hs=blur(h,5)
    gy=cv2.Sobel(hs,cv2.CV_32F,0,1,ksize=5)/20; gx=cv2.Sobel(hs,cv2.CV_32F,1,0,ksize=5)/20
    # muscles: thigh, flank, shoulder, ribs and spine, as gentle bumps that catch the light
    def bump(cu,cv,ru,rv): return np.exp(-(((u-cu)/ru)**2+((v-cv)/rv)**2)*1.2)
    hm=1.0*bump(.10,62,.13,62)+.55*bump(.02,10,.07,26)+.5*bump(.33,40,.14,34)+.85*bump(.88,78,.085,58)+.5*bump(.80,28,.10,26)+.6*bump(1.02,30,.07,30)
    hm+=.10*np.sin((u-.45+v*.0005)*2*np.pi/.052)*bump(.62,78,.16,40)+.35*np.exp(-((v+16)/9)**2)*ss(u,.1,.3)*(1-ss(u,.8,.95))
    my=cv2.Sobel(hm.astype(np.float32),cv2.CV_32F,0,1,ksize=5)/128; mx=cv2.Sobel(hm.astype(np.float32),cv2.CV_32F,1,0,ksize=5)/128
    lg=np.log(np.clip(L,0,1)+.035); lb=blur(lg*a1,14)/np.maximum(blur(a1,14),.05); micro=np.clip(blur(lg-lb,1.1),-.5,.6)*(1-white)*ss(a1,.9,1)
    light=np.clip(.5+gy*5.5-gx*1.2+my*9.-mx*5.+micro*.30,0,1)
    base=blur(L*a1,16)/np.maximum(blur(a1,16),.05); detail=L-base
    t=.16+.46*light+np.clip(base*(1-white),0,.35)*.75+np.clip(detail,-.1,.25)*2.7
    t=t+fur*.045*(1-white)
    coat=COATS[trap]; col=ramp(np.clip(t,0,1),coat)
    if coat[3]=='brindle':
        mu=(u*420+300).astype(np.float32); mv=(v+350).astype(np.float32); s=cv2.remap(stripes,mu,mv,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT)
        col=col*(1-.5*ss(s,-.1,1.2))[...,None]
    if coat[3]=='patch':
        pm=ss(1-np.hypot((u-.10)/.25,(v+5)/85),0,.45)+ss(1-np.hypot((u-1.13)/.17,(v+25)/75),0,.12); pm=ss(np.clip(pm,0,1)+blotch*.22+stripes*.10,.38,.56)[...,None]
        col=col*(1-pm)+ramp(np.clip(t,0,1),((.06,.10,.18),(.17,.27,.42),(.36,.5,.66)))*pm
    if trap==2: col=np.clip(col*.45+rgb*.8+.012*light[...,None],0,1)
    wh=np.clip((rgb*.3+L[...,None]*np.array((.67,.70,.72),np.float32))*1.08,0,1); col=col*(1-white[...,None])+wh*white[...,None]
    # keep the eye, nose and collar as filmed
    (ex,ey),(nx,ny)=MK[n]
    spot=np.maximum(1-ss(np.hypot((xx-ex)/15,(yy-ey)/10),.45,1.),1-ss(np.hypot((xx-nx)/15,(yy-ny)/12),.6,1.))*ss(a1,.6,1)
    dark=spot[...,None]*(1 if trap!=2 else 0); col=col*(1-dark)+np.clip(rgb*.9,0,1)*dark
    # a plain leather collar over the filmed one
    d=np.radians(PT[n]-14); px=(xx-bx)*np.cos(d)+(yy-by)*np.sin(d); py=-(xx-bx)*np.sin(d)+(yy-by)*np.cos(d)
    px=px+py*.22-4-((py/60)**2)*5; band=(1-ss(np.abs(px),6.5,9))*ss(a1,.4,.9)*(1-ss(np.abs(py),78,84))
    leather=np.float32((.05,.06,.085))*(.5+1.1*light)[...,None]+np.float32((.10,.11,.12))*(1-ss(np.abs(np.abs(px)-4.5),.5,1.6))[...,None]
    col=col*(1-band[...,None])+leather*band[...,None]
    under=ss(v,25,135)*ss(u,.0,.12)*(1-ss(u,1.0,1.12))*ss(G[n]-yy,60,140); col=col*(1-.42*under)[...,None]     # the belly and chest turn away from the lights
    # ---- racing muzzle: a light wire basket over the snout
    mdx,mdy=nx-ex,ny-ey; ml=np.hypot(mdx,mdy); mdx/=ml; mdy/=ml; qx,qy=-mdy,mdx
    P=lambda s,w:(int((ex+mdx*ml*s+qx*w)*8),int((ey+mdy*ml*s+qy*w)*8))
    wire=np.zeros((H,W),np.float32)
    def run(pts,th): cv2.polylines(wire,[np.array(pts,np.int32)],False,1.,th,cv2.LINE_AA,3)
    top=lambda s:-8-9*(1-s); bot=lambda s:34-15*max(0,s-.2)*1.15
    for s_ in (.34,.58,.82,1.03): run([P(s_+.05*np.sin(q*np.pi),top(s_)+(bot(s_)-top(s_))*q) for q in np.linspace(0,1,12)],3 if s_ not in (.34,) else 5)
    for q in (0,.33,.66,1): run([P(s_+.05*np.sin(q*np.pi),top(s_)+(bot(s_)-top(s_))*q) for s_ in np.linspace(.34,1.03,12)],3)
    run([P(1.03,top(1.03)),P(1.10,4),P(1.11,12),P(1.03,bot(1.03))],4)
    run([P(.34,top(.34)+4),P(-.25,-16),P(-.62,-12)],3)                                          # strap behind the ears
    wire=np.clip(blur(wire,.6),0,1); shadow=np.roll(np.roll(wire,4,0),2,1)*a1*.35; col=col*(1-shadow[...,None])
    wc=np.array((.66,.69,.71) if trap in (2,4,5) else (.10,.10,.11),np.float32)*(.7+.5*np.roll(wire,1,0)[...,None])
    a1=np.maximum(a1,wire*.96); col=col*(1-wire[...,None])+np.clip(wc,0,1)*wire[...,None]
    # ---- racing jacket
    top=np.where(solid.any(0),solid.argmax(0),H).astype(np.float32)
    ub=.47; uf=.925-.0
    xs=np.arange(W); xb=ax+ux*ln*ub; xf=ax+ux*ln*uf
    depth=118+16*np.sin(np.clip((xs-xb)/(xf-xb),0,1)*np.pi*.9)          # how far down the ribs the cloth comes
    depth=np.where(xs>xb+(xf-xb)*.72,depth+14,depth)
    inside=cv2.GaussianBlur(((yy<(top+depth)[None,:])&(yy>top[None,:]-6)).astype(np.float32),(0,0),1.6)
    slant=(yy-(top[None,:]+40))*.0016
    back=ss(u+slant*.35,ub-.004,ub+.004); front=1-ss(u+slant*.9,uf-.004,uf+.004)
    jm=inside*back*front*ss(a1,.35,.8)
    jc,ink=JACK[trap]
    if jc is None:
        st=(np.sin((u-ub)*2*np.pi/.066)>0).astype(np.float32); st=blur(st,.9)[...,None]; cloth=st*np.array((.07,.065,.065),np.float32)+(1-st)*np.array((.93,.94,.94),np.float32)
    else: cloth=np.ones((H,W,1),np.float32)*np.array(jc,np.float32)
    # number, following the back
    im=Image.new('L',(240,240)); ImageDraw.Draw(im).text((60,0),str(trap),font=FONT,fill=255); num=np.asarray(im).astype(np.float32)/255
    ang=np.degrees(np.arctan2(uy,ux)); uc=(ub+uf)/2+.015; cx=ax+ux*ln*uc; cy=float(np.interp(cx,xs,top))+64
    ys_,xs_=np.nonzero(num>.5); ccx,ccy=(xs_.min()+xs_.max())/2,(ys_.min()+ys_.max())/2
    M=cv2.getRotationMatrix2D((ccx,ccy),-ang,.46); M[:,2]+=(cx-ccx,cy-ccy); nm=cv2.warpAffine(num,M,(W,H),flags=cv2.INTER_AREA)
    if jc is None:
        disc=1-ss(np.hypot(xx-cx,yy-cy),42,45); cloth=cloth*(1-disc[...,None])+np.array((.95,.95,.95),np.float32)*disc[...,None]
    cloth=cloth*(1-nm[...,None])+np.array(ink,np.float32)*nm[...,None]
    fold=blur(rng.normal(0,1,(H,W)).astype(np.float32),1)*0
    wr=np.sin((u*38+v*.028)+np.sin(v*.05+n*.55)*1.1)*.035+np.sin(u*71-v*.05+n*.3)*.018
    shade=(.50+.62*light+np.clip(detail,-.06,.12)*1.4+wr)
    edge=jm*(1-np.clip(blur(jm,3.5)*1.0,0,1)); 
    shade=shade*(1-.30*ss(v,30,130)); cloth=np.clip(cloth*shade[...,None]+.02*light[...,None],0,1)*(1-.45*np.clip(edge*2,0,1))[...,None]
    drop=np.clip(blur(jm,5)-jm,0,1)*.6; col=col*(1-drop[...,None])          # cloth casts a little shadow on the coat
    col=col*(1-jm[...,None])+cloth*jm[...,None]
    # darker towards the belly and legs: light comes from the sky, and the sand bounces a little warm light back
    low=ss((yy-G[n]+250)/250,0,1); col=col*(1-.16*low)[...,None]+np.array((.02,.035,.05))*(low*a1)[...,None]*.6
    # floodlights from above leave a cool edge along the back and head
    rim=np.clip(a1-np.roll(blur(a1,2.2),7,0),0,1)*ss(a1,.5,1)*(1-ss(yy,G[n]-110,G[n]-60)); col=col+rim[...,None]*np.array((.34,.31,.27),np.float32)*(.35+.65*(1-col))
    q=np.dstack([np.clip(col,0,1)*a1[...,None],a1]).astype(np.float32)
    return q
def cell(q,n):
    M=np.float32([[OUT,0,-X0*OUT],[0,OUT,(CH-14)-G[n]*OUT]])          # ground sits 14px above the bottom of every cell
    s=cv2.GaussianBlur(q,(0,0),.55); return np.clip(cv2.warpAffine(s,M,(CW,CH),flags=cv2.INTER_LINEAR),0,1)
if __name__=='__main__':
    print(CW,CH)
    if sys.argv[1]=='test':
        rows=[]
        for trap,n in ((1,0),(2,5),(3,8),(4,11),(5,15),(6,18),(1,14),(6,10),(5,21),(3,4)):
            c=cell(build(n,trap),n); bg=np.array([.45,.58,.68]); g=np.clip(c[...,:3]+bg*(1-c[...,3:]),0,1); rows.append((g*255).astype(np.uint8))
        cv2.imwrite('coats.png',np.vstack([np.hstack(rows[k:k+2]) for k in range(0,10,2)]))

    else:
        import os; out=sys.argv[2]; os.makedirs(out,exist_ok=True); sh=[]
        for trap in range(1,7):
            sheet=np.zeros((CH*5,CW*5,4),np.float32)
            for n in range(N):
                c=cell(build(n,trap),n); r,k=divmod(n,5); sheet[r*CH:(r+1)*CH,k*CW:(k+1)*CW]=c
                if trap==1:
                    col=np.clip(c[...,3].sum(0)/95,0,1); sh.append(col)
            a=sheet[...,3:]; rgb=np.where(a>.004,sheet[...,:3]/np.maximum(a,.004),0)
            im=Image.fromarray((np.dstack([rgb[...,::-1],a])*255+.5).astype(np.uint8),'RGBA'); im.save(f'{out}/dog-{trap}.webp',quality=80,alpha_quality=85,method=6); print(trap,os.path.getsize(f'{out}/dog-{trap}.webp')//1024,'KB',im.size,flush=True)
        # soft shadow under each frame: the outline pressed flat onto the sand
        SH=40; S=np.zeros((SH*N,CW),np.float32); yy=np.linspace(-1,1,SH)[:,None]
        for n,col in enumerate(sh): S[n*SH:(n+1)*SH]=cv2.GaussianBlur(np.exp(-(yy/.42)**2)*col[None,:],(0,0),sigmaX=9,sigmaY=2)
        Image.fromarray(np.dstack([np.zeros((SH*N,CW,3),np.uint8),(S*255).astype(np.uint8)]),'RGBA').save(f'{out}/shadow.webp',quality=70,method=6)
