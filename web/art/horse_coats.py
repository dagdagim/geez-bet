"""Gives the 16 photos eight coats, silks and numbered saddle cloths, and writes the sheets."""
import cv2, numpy as np, sys, os
from PIL import Image,ImageDraw,ImageFont
W,H,GY=1300,920,860; N=16; OUT=.64; X0,X1,Y0=26,1106,172; CW,CH=int((X1-X0)*OUT)//2*2,int((GY-Y0)*OUT+14)//2*2
FONT=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',210)
# in each photo: nape, throat, hand (top right, bottom), front and back of the waist; then the top of the horse's head
RIDER=[((158,150),(183,190),(248,288),(212,302),(135,285),(52,266)),((158,158),(180,192),(245,293),(195,302),(130,282),(48,266)),((165,135),(183,178),(245,265),(192,285),(125,258),(52,232)),((165,133),(180,178),(235,262),(185,285),(125,262),(48,232)),
((165,130),(178,175),(235,262),(175,290),(120,250),(42,230)),((165,145),(178,180),(230,272),(188,295),(122,262),(48,240)),((165,140),(180,182),(245,285),(195,295),(122,268),(48,240)),((163,140),(178,180),(255,278),(205,292),(125,268),(48,240)),
((162,165),(178,180),(275,268),(222,284),(120,268),(52,245)),((160,158),(178,190),(272,280),(228,298),(127,275),(50,258)),((155,158),(175,190),(275,290),(212,297),(122,272),(48,260)),((158,155),(178,190),(292,298),(212,298),(122,280),(50,255)),
((158,160),(175,188),(272,290),(208,298),(122,280),(52,250)),((158,160),(178,192),(270,295),(208,302),(128,285),(52,255)),((158,160),(180,188),(255,290),(202,302),(128,285),(52,258)),((158,160),(180,192),(235,295),(192,308),(125,285),(48,258))]
RIDER=np.array(RIDER,np.float32)+(520,100)
POLL=[940,926,915,920,920,940,965,975,985,985,990,985,975,965,935,940]
# coat: shadow, middle, light (BGR 0-1); then the mane, tail and lower legs; white on legs
COATS={1:((.030,.055,.125),(.085,.165,.335),(.25,.42,.66),(.012,.014,.020),0),     # bay
 2:((.016,.022,.040),(.045,.065,.115),(.17,.23,.33),(.010,.010,.013),0),           # dark bay
 3:((.035,.080,.205),(.095,.215,.465),(.30,.50,.78),(.070,.165,.370),1),           # chestnut
 4:((.27,.27,.275),(.57,.575,.58),(.90,.91,.92),(.20,.20,.205),0),                 # grey
 5:((.010,.010,.012),(.030,.029,.031),(.14,.14,.15),(.008,.008,.009),0),           # black
 6:((.045,.085,.170),(.135,.250,.445),(.36,.54,.76),(.016,.018,.024),0),           # light bay
 7:((.022,.036,.085),(.060,.105,.220),(.20,.31,.49),(.040,.070,.150),1),           # liver chestnut
 8:((.120,.120,.130),(.295,.295,.310),(.62,.62,.64),(.055,.055,.060),0)}           # steel grey
RED,WHITE,BLUE,YELLOW,GREEN,BLACK,ORANGE,PINK=[(.10,.07,.74),(.93,.94,.94),(.62,.22,.05),(.06,.78,.96),(.18,.42,.05),(.055,.05,.05),(.04,.40,.94),(.66,.48,.96)]
CLOTH={1:(RED,WHITE),2:(WHITE,BLACK),3:(BLUE,WHITE),4:(YELLOW,BLACK),5:(GREEN,WHITE),6:(BLACK,YELLOW),7:(ORANGE,BLACK),8:(PINK,BLACK)}
NUM={}
def ss(x,a,b): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def blur(x,s): return cv2.GaussianBlur(x,(0,0),s)
def ramp(t,c):
    t=t[...,None]; a,b,d=[np.array(v,np.float32) for v in c[:3]]; return np.where(t<.5,a+(b-a)*t*2,b+(d-b)*(t-.5)*2)
def poly(pts,soft=1.):
    m=np.zeros((H,W),np.float32); cv2.fillPoly(m,[np.int32(np.array(pts)*8)],1.,cv2.LINE_AA,3); return blur(m,soft)
yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
dap=blur(np.random.default_rng(5).normal(0,1,(H,W)).astype(np.float32),7); dap/=dap.std()
fur=cv2.GaussianBlur(np.random.default_rng(4).normal(0,1,(H,W)).astype(np.float32),(0,0),sigmaX=4,sigmaY=1.2); fur/=fur.std()
def parts(n):
    z=np.load(f'horse/norm/{n:02d}.npz'); L,a=z['L'].astype(np.float32),z['a'].astype(np.float32)
    nape,thr,h1,h2,wf,wb=RIDER[n]
    # small holes the cut-out left inside the horse
    hole=1-a; k,lab,st,ce=cv2.connectedComponentsWithStats((a<.5).astype(np.uint8))
    for i in range(1,k):
        x,y,w,h,s=st[i]
        if (s<900 and ce[i][0]<840) or (560<ce[i][0]<720 and 440<ce[i][1]<640 and s<9000): a=np.maximum(a,blur(cv2.dilate((lab==i).astype(np.float32),np.ones((7,7))),1))
    q=(np.clip(L,0,1.2)/1.2*255).astype(np.uint8); L=cv2.fastNlMeansDenoising(q,None,9,5,15).astype(np.float32)/255*1.2
    s=blur(L,1.)
    leg=poly([(wb[0]-12,wb[1]-6),(wf[0]+4,wf[1]-22),(wf[0]+30,wf[1]+20),(wf[0]+62,wf[1]+75),(wf[0]+66,wf[1]+165),(wf[0]-10,wf[1]+165),(wf[0]-12,wf[1]+90),(wb[0]-12,wb[1]+60)],2)
    trous=ss(s,.66,.80)*leg*a; k,lab,st,_=cv2.connectedComponentsWithStats((trous>.5).astype(np.uint8)); b=1+np.argmax(st[1:,4]); trous=trous*blur(cv2.dilate((lab==b).astype(np.float32),np.ones((5,5))),1)
    shirt=poly([(wb[0]-30,wb[1]+10),(wb[0]-30,nape[1]),nape,thr,(thr[0]+22,thr[1]+4),(h1[0]+6,h1[1]-18),(h1[0]+6,h1[1]),h2,(wf[0],wf[1]+6)],1.2)*a*(1-trous)
    head=poly([(nape[0]-30,nape[1]-100),(nape[0]+110,nape[1]-100),(nape[0]+110,thr[1]),(thr[0]+2,thr[1]+2),(nape[0]-2,nape[1]+2),(nape[0]-30,nape[1])],1.)*a*(1-shirt)
    ht=np.nonzero((a*head)[:,int(nape[0]):int(nape[0])+60]>.5)[0].min()
    cap=head*(1-ss(yy-(ht+33)+(xx-nape[0]-30)*-.10,-1.5,1.5))
    return L,a,trous,shirt,head,cap
def build(n,k,P):
    L,a,trous,shirt,head,cap=P; nape,thr,h1,h2,wf,wb=RIDER[n]; rider=np.clip(trous+shirt+head,0,1); horse=a*(1-rider)
    in_=horse>.9; lo,mid,hi=np.percentile(L[in_],[6,50,97]); t0=np.clip((L-lo)/(hi-lo),0,1.3); md=(mid-lo)/(hi-lo); t0=t0**(np.log(.40)/np.log(max(md,.1)))
    # roundness from the outline, lit from above
    solid=(a>.5).astype(np.uint8); dist=cv2.distanceTransform(solid,cv2.DIST_L2,5); h=blur(np.sqrt(np.clip(dist,0,80)/80.),5)
    gy=cv2.Sobel(h,cv2.CV_32F,0,1,ksize=5)/20; gx=cv2.Sobel(h,cv2.CV_32F,1,0,ksize=5)/20; form=np.clip(.5+gy*5-gx*1.,0,1)
    body=cv2.morphologyEx(solid,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(79,79))).astype(np.float32); limbs=blur((1-body),5)*ss(yy,570,620); low=ss(yy,625,700)*limbs
    tail=(1-ss(xx,312,332))*(1-ss(yy,520,545))
    topy=np.where(solid.any(0),solid.argmax(0),H).astype(np.float32); pad=np.where(np.arange(W)<h1[0]+18,H,topy); mane=ss(xx,h1[0]+4,h1[0]+40)*(1-ss(xx,POLL[n]-8,POLL[n]+12))*(1-ss(yy-cv2.GaussianBlur(topy[None],(0,0),7)-32,-12,10))
    dark=np.clip(np.maximum(np.maximum(tail,mane),low),0,1); c=COATS[k]
    calm=blur(t0*horse,3.5)/np.maximum(blur(horse,3.5),.05); t0=calm*.75+t0*.25; micro=(L-blur(L,6))*.7
    t=np.clip(.44*t0+.56*form-.03+micro*2.2+fur*.018,0,1); col=ramp(t,c)
    if k in (4,8): col=col*(1+(.10*np.clip(dap,-1,1.4)*(1-dark)*ss(form,.2,.5))[...,None])
    hair=np.array(c[3],np.float32)*(.45+1.5*t[...,None])+.05*(np.clip(fur*.5+micro*9,0,1.5)*ss(t,.35,.8))[...,None]*np.array((.8,.9,1.)); col=col*(1-dark[...,None])+hair*dark[...,None]
    if c[4]: sock=ss(yy-GY+92+fur*3,-8,8)*limbs; col=col*(1-sock[...,None])+np.float32([.72,.76,.79])*(.35+.75*t[...,None])*sock[...,None]
    hoof=ss(blur(L,1.2),.62,.80)*limbs*(0 if k in (4,) else .55); col=col*(1-hoof[...,None])+np.float32([.36,.42,.47])*hoof[...,None]
    soft=ss(yy,470,610)*(1-limbs)*.36; col=col*(1-soft[...,None])                         # the belly turns away from the light
    # ---- eye and bridle, placed from the top of the head and the nose
    p=np.array([POLL[n],topy[POLL[n]]+4]); ys,xs=np.nonzero((a>.5)&(xx>POLL[n])&(yy<620)&(yy>p[1]-10)); far=np.argmax((xs-p[0])+(ys-p[1])*.9); q=np.array([xs[far],ys[far]],np.float64); ln=np.hypot(*(q-p)); d=(q-p)/ln; e=np.array([-d[1],d[0]])
    def across(s_):                                    # the face's front and back edge at this point
        w=[w for w in range(-60,80) if 0<=int(p[1]+d[1]*ln*s_+e[1]*w)<H and 0<=int(p[0]+d[0]*ln*s_+e[0]*w)<W and a[int(p[1]+d[1]*ln*s_+e[1]*w),int(p[0]+d[0]*ln*s_+e[0]*w)]>.5]; return (w[0],w[-1]) if w else (0,0)
    at=lambda s_,w: p+d*ln*s_+e*w
    strap=np.zeros((H,W),np.float32)
    def run(pts,th): cv2.polylines(strap,[np.int32(np.array(pts)*8)],False,1.,th,cv2.LINE_AA,3)
    f0,f1=across(.70); mouth=at(.84,across(.84)[0]+.72*(across(.84)[1]-across(.84)[0])); run([at(.70,f0),at(.71,(f0+f1)/2),at(.70,f1)],5); run([at(.02,2),at(.36,across(.36)[0]+38),at(.70,f0+.62*(f1-f0)),mouth],4); run([at(.20,across(.20)[0]),at(.17,30)],4)
    strap=np.clip(blur(strap,.7),0,1)*a; col=col*(1-np.roll(strap,3,0)[...,None]*.35); col=col*(1-strap[...,None])+np.float32([.03,.035,.05])*(.6+.9*form)[...,None]*strap[...,None]
    ey=at(.37,across(.37)[0]+15); q1=(xx-ey[0])*d[0]+(yy-ey[1])*d[1]; q2=(xx-ey[0])*e[0]+(yy-ey[1])*e[1]; r_=np.hypot(q1/9.5,q2/6.5); lid=(1-ss(r_,.9,1.7))*.55; col=col*(1-lid[...,None]); eye=1-ss(r_,.65,.95); col=col*(1-eye[...,None])+np.float32([.02,.02,.03])*eye[...,None]; gl=np.exp(-((xx-ey[0]+1)**2+(yy-ey[1]+2.5)**2)/3.)*.8; col=col+gl[...,None]
    rein=np.zeros((H,W),np.float32); m_=(mouth+h1)/2+np.array([0,16]); cv2.polylines(rein,[np.int32(np.array([(1-v_)**2*mouth+2*v_*(1-v_)*m_+v_*v_*(h1+np.array([-8,8])) for v_ in np.linspace(0,1,20)])*8)],False,1.,3,cv2.LINE_AA,3); rein=blur(rein,.6); col=col*(1-np.roll(rein*a,4,0)[...,None]*.3); col=col*(1-rein[...,None])+np.float32([.05,.055,.07])*rein[...,None]; a=np.maximum(a,rein*.95)
    # ---- saddle cloth, following the horse's back
    xb=540.; yb=float(np.median(topy[532:548])); gy_=float(h2[1])+3; sl=np.clip((gy_-yb)/(h2[0]-xb),-.35,.35); ca=np.arctan(sl)
    P0=np.array([600.,yb+sl*60]); ux=np.array([np.cos(ca),np.sin(ca)]); uy=np.array([-np.sin(ca),np.cos(ca)]); u=(xx-P0[0])*ux[0]+(yy-P0[1])*ux[1]; v=(xx-P0[0])*uy[0]+(yy-P0[1])*uy[1]
    ink_c,ink=CLOTH[k][0],CLOTH[k][1]
    cm=ss(u,-58,-55.5)*(1-ss(u,112,115))*(1-ss(v-np.sin(u*.05+n)*1.5,108,110.5))*horse
    im=Image.new('L',(240,240)); ImageDraw.Draw(im).text((120,120),str(k),font=FONT,fill=255,anchor='mm'); num=np.asarray(im).astype(np.float32)/255
    sc=.40; c0=P0+ux*-10+uy*60; M=cv2.getRotationMatrix2D((120,120),-np.degrees(ca),sc); M[:,2]+=c0-120; nm=cv2.warpAffine(num,M,(W,H),flags=cv2.INTER_AREA)
    cloth=np.ones((H,W,1),np.float32)*np.array(ink_c,np.float32); edge=np.clip(ss(np.abs(v-100),0,3.5)+ss(u+49,0,3)*0,0,1); cloth=cloth*(1-nm[...,None])+np.array(ink,np.float32)*nm[...,None]
    fold=np.sin(u*.10+v*.03+n*.7)*.05+np.sin(u*.21-v*.02+n*1.3)*.03; sh=(.62+.42*form+fold+micro*1.2)*(1-.28*ss(v,40,112)); cloth=np.clip(cloth*sh[...,None],0,1)
    # where the number and the plain cloth around it lie, for horse_sheet.py
    NUM[k,n]=cell(nm),cell(ss(u,-54,-49)*(1-ss(u,20,26))*ss(v,16,22)*(1-ss(v,98,103))*cm)
    drop=np.clip(blur(cm,5)-cm,0,1)*.7; col=col*(1-drop[...,None]); col=col*(1-cm[...,None])+cloth*cm[...,None]
    # girth strap and saddle flap
    # ---- rider
    sh=np.clip((L-.30)/.30,0,1); sl_=.50+.62*np.clip(form*.7+sh*.45,0,1)+micro*2.4
    silk=np.array(CLOTH[k][0],np.float32); alt=np.array(CLOTH[k][1],np.float32)
    # sleeves in the second colour: from the shoulder to the hand
    d=(h1-thr)/np.hypot(*(h1-thr)); s1=(xx-thr[0])*d[0]+(yy-thr[1])*d[1]; s2=-(xx-thr[0])*d[1]+(yy-thr[1])*d[0]; arm=ss(s1,34,37)*(1-ss(np.abs(s2-12),40,44))
    sc_=silk*(1-arm[...,None])+alt*arm[...,None]; shirt_c=np.clip(sc_*sl_[...,None]+.03*form[...,None],0,1)
    tr=np.float32([.93,.95,.96])*np.clip(.30+.75*np.clip(L/.95,0,1)+(form-.5)*.35,0,1)[...,None]
    capc=np.clip(silk*(.55+.75*form)[...,None]+.10*ss(form,.75,1)[...,None],0,1)
    skin=np.float32([.16,.23,.36])*(.35+1.25*np.clip(form*.6+t0*.5,0,1.2))[...,None]                # the face stays as photographed, in a warm tone
    rd=np.clip(blur(rider,5),0,1)*horse*.45; col=col*(1-rd[...,None])
    col=col*(1-trous[...,None])+tr*trous[...,None]; col=col*(1-shirt[...,None])+shirt_c*shirt[...,None]; face=head*(1-cap); col=col*(1-face[...,None])+skin*face[...,None]; col=col*(1-cap[...,None])+capc*cap[...,None]
    glove=np.exp(-((xx-h1[0]+8)**2+(yy-h1[1]-4)**2)/150.)*a; col=col*(1-glove[...,None])+np.float32([.10,.10,.11])*glove[...,None]
    # boot
    ys,xs=np.nonzero(trous>.5); by=ys.max(); bx=float(np.median(xs[ys>by-10]))
    boot=poly([(bx-17,by-14),(bx+19,by-14),(bx+15,by+40),(bx+14,by+66),(bx+40,by+74),(bx+42,by+84),(bx-12,by+84),(bx-11,by+40)],1.1)
    shine=np.exp(-((xx-bx-5-(yy-by)*-.05)/4.5)**2)*.30; bc=np.float32([.035,.034,.036])+np.float32([1,1,1])*shine[...,None]*.5; bs=np.clip(blur(boot,4)-boot,0,1)*.6*a; col=col*(1-bs[...,None]); col=col*(1-boot[...,None])+bc*boot[...,None]; a=np.maximum(a,boot)
    st=poly([(bx-15,by+84),(bx+30,by+84),(bx+30,by+89),(bx-15,by+89)],.8); col=col*(1-st[...,None])+.62*st[...,None]; a=np.maximum(a,st)
    rim=np.clip(a-np.roll(blur(a,2.2),7,0),0,1)*ss(a,.5,1)*(1-ss(yy,GY-260,GY-200)); col=col+rim[...,None]*np.float32([.34,.32,.28])*(.30+.6*(1-col))
    g=ss((yy-GY+250)/250,0,1); col=col*(1-.12*g)[...,None]+np.float32([.015,.03,.04])*(g*a)[...,None]*.6
    # pale paper showed at the edges
    return np.dstack([np.clip(col,0,1)*a[...,None],a]).astype(np.float32)
def cell(q):
    M=np.float32([[OUT,0,-X0*OUT],[0,OUT,(CH-14)-GY*OUT]]); return np.clip(cv2.warpAffine(cv2.GaussianBlur(q,(0,0),.6),M,(CW,CH),flags=cv2.INTER_LINEAR),0,1)
if __name__=='__main__':
    print(CW,CH)
    if len(sys.argv)<2:
        c=[]
        for k,n in ((1,5),(2,0),(3,8),(4,2),(5,11),(6,14),(7,6),(8,10)):
            q=cell(build(n,k,parts(n))); bg=np.float32([.30,.52,.42]); c.append((np.clip(q[...,:3]+bg*(1-q[...,3:]),0,1)*255).astype(np.uint8))
        cv2.imwrite('horse/coats.png',np.vstack([np.hstack(c[i:i+2]) for i in range(0,8,2)]))
    else:
        out=sys.argv[1]; os.makedirs(out,exist_ok=True); PS=[parts(n) for n in range(N)]; sh=[]
        for k in range(1,9):
            S=np.zeros((CH*4,CW*4,4),np.float32)
            for n in range(N):
                c=cell(build(n,k,PS[n])); np.savez_compressed(f'horse/number-{k}-{n:02d}.npz',digit=NUM[k,n][0],cloth=NUM[k,n][1]); r,q=divmod(n,4); S[r*CH:(r+1)*CH,q*CW:(q+1)*CW]=c
                if k==1: sh.append(np.clip(c[...,3].sum(0)/130,0,1))
            a=S[...,3:]; rgb=np.where(a>.004,S[...,:3]/np.maximum(a,.004),0); im=Image.fromarray((np.dstack([rgb[...,::-1],a])*255+.5).astype(np.uint8),'RGBA'); f=f'{out}/horse-{k}.webp'; im.save(f,quality=80,alpha_quality=85,method=6); print(k,os.path.getsize(f)//1024,'KB',im.size,flush=True)
        SH=40; S=np.zeros((SH*N,CW),np.float32); y=np.linspace(-1,1,SH)[:,None]
        for n,c in enumerate(sh): S[n*SH:(n+1)*SH]=cv2.GaussianBlur(np.exp(-(y/.42)**2)*c[None,:],(0,0),sigmaX=9,sigmaY=2)
        Image.fromarray(np.dstack([np.zeros((SH*N,CW,3),np.uint8),(S*255).astype(np.uint8)]),'RGBA').save(f'{out}/horse-shadow.webp',quality=70,method=6)
