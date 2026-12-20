"""Turns cut-out video frames into one clean, level, loopable gallop.  Saves norm/NN.npy (premultiplied BGRA float)."""
import cv2, numpy as np, os
os.makedirs('norm', exist_ok=True)
W, H, MX, MY = 1500, 820, 720, 330          # output canvas and where the middle of the back sits
# frame: rump, collar, scale, tilt, height of body above ground
K = {
162:((290,395),(695,425),.93, 2,332),166:((295,385),(735,440),.96, 3,328),170:((310,385),(775,445),.98, 3,325),
174:((320,385),(810,465),1.0, 3,322),178:((355,395),(850,490),1.02,3,318),182:((375,395),(895,505),1.05,3,310),
186:((410,405),(940,515),1.07,3,305),190:((440,425),(990,510),1.09,2,300),194:((480,440),(1025,500),1.10,1,295),
198:((505,455),(1055,485),1.10,0,292),202:((530,468),(1072,468),1.10,-1,292),206:((555,470),(1088,440),1.09,-2,286),
210:((580,465),(1100,415),1.07,-4,280),214:((600,460),(1110,382),1.05,-5,277),218:((610,455),(1108,345),1.02,-7,279),
222:((615,440),(1100,312),.99,-8,283),226:((615,425),(1085,297),.96,-9,289),230:((605,400),(1064,285),.93,-9,298),
234:((600,380),(1052,265),.90,-9,310),238:((595,355),(1028,245),.87,-9,322),242:((595,330),(1004,228),.84,-8,336),
246:((580,305),(962,215),.81,-8,343),250:((575,285),(918,212),.78,-8,340)}
IDS = sorted(K)
JOIN={178:[((892,742),(930,776))],182:[((812,742),(845,765))]}
MISSED={178:[(905,750,1000,800)],182:[(820,745,910,785)],194:[(855,735,950,790)],226:[(580,615,660,685)]}

def load(i):
    f = cv2.imread(f'full/{i:03d}.png')[620:1500].astype(np.float32)/255
    a = cv2.imread(f'mat/{i:03d}.png',0).astype(np.float32)/255
    for x0,y0,x1,y1 in MISSED.get(i,[]):
        # white paws the cut-out lost: grass has almost no blue in it, white fur does
        b=cv2.GaussianBlur(f[y0:y1,x0:x1,0],(0,0),1.2); m=np.clip((b-.40)/.16,0,1); a[y0:y1,x0:x1]=np.maximum(a[y0:y1,x0:x1],m)
    for (x0,y0),(x1,y1) in JOIN.get(i,[]):
        line=np.zeros(a.shape,np.float32); cv2.line(line,(x0,y0),(x1,y1),1.,17,cv2.LINE_AA); add=np.clip(line-a,0,1); f=f*(1-add[...,None])+np.float32([.62,.66,.70])*add[...,None]; a=np.maximum(a,line)
    # drop specks that are not the dog
    n, lab, st, _ = cv2.connectedComponentsWithStats((a>.25).astype(np.uint8))
    big = 1+np.argmax(st[1:,4]); near = cv2.dilate((lab==big).astype(np.uint8), np.ones((61,61)))
    ok = [k for k in range(1,n) if k==big or (st[k,4]>260 and near[lab==k].any())]
    keep = cv2.dilate(np.isin(lab,ok).astype(np.uint8), np.ones((5,5)))
    a = np.clip((a*keep-.12)/.76,0,1)
    # edge pixels carry grass colour: pull colour outwards from inside the dog
    core = (cv2.erode((a>.95).astype(np.uint8), np.ones((5,5)))).astype(np.float32)
    num, den = f*core[...,None], core.copy()
    out, got = f*core[...,None], core.copy()
    for r in (5,9,17,33):
        b = cv2.GaussianBlur(num,(r,r),0); d = cv2.GaussianBlur(den,(r,r),0)
        fill = (got<.5)&(d>1e-3); out[fill] = (b/np.maximum(d,1e-3)[...,None])[fill]; got[fill]=1
    thin = cv2.GaussianBlur(a,(0,0),2)
    f = out*(got[...,None]>.5)+f*(got[...,None]<=.5)
    # sun haze lifts the blacks and tints them; take it off again
    body = (a>.95)&(f.max(2)<.55)
    haze = np.percentile(f[body],22,axis=0); lum = haze.mean()
    target = np.array([.045,.035,.04],np.float32)
    f = np.clip((f-haze)/(1-haze)+target,0,1)
    return f, a

def tilt_xy(x,y,t): return x, y - x*np.tan(np.radians(t))
def matrix(i):
    R,C,s,t,_ = K[i]; mx,my = (R[0]+C[0])/2,(R[1]+C[1])/2; k = np.tan(np.radians(t))
    return np.array([[1/s,0,MX-mx/s],[-k/s,1/s,MY-my/s+k*mx/s]],np.float32)
def at(i,p): return matrix(i)@np.array([p[0],p[1],1.])
def warp(img,M): return cv2.warpAffine(img,M,(W,H),flags=cv2.INTER_AREA if False else cv2.INTER_CUBIC)
def over(top,bot): return top+bot*(1-top[...,3:4])
def poly(pts,soft):
    m=np.zeros((H,W),np.float32); cv2.fillPoly(m,[np.array(pts,np.int32)],1.); return cv2.GaussianBlur(m,(0,0),soft)

F={}
for i in IDS:
    f,a=load(i); p=np.dstack([f*a[...,None],a]); F[i]=np.clip(warp(p,matrix(i)),0,1)

# ---- head, taken whole from one frame, with a little neck behind the collar
HS=174; hc=at(HS,K[HS][1])
def local(i,pts): return [at(i,p) for p in pts]
headmask=poly(local(HS,[(772,400),(800,380),(1079,380),(1079,570),(925,560),(840,512),(800,525),(778,480)]),3)
HEAD=F[HS]*headmask[...,None]
# head pitch through the stride, in degrees (positive = nose down)
PITCH={182:0,186:-1,190:-2,194:-3,198:-5,202:-7,206:-9,210:-11,214:-12,218:-13,222:-13,226:-12,230:-11,234:-10,238:-9,242:-8,246:-7,250:-5}
# ---- near front paw, for the frames where it is out of shot
PS=190; paw0=at(PS,(972,776))
pawmask=poly(local(PS,[(964,764),(985,762),(1030,757),(1062,764),(1062,798),(985,798),(964,788)]),1.2)
PAW=F[PS]*pawmask[...,None]
PAWS={178:((1052,738),24),182:((1064,768),20),186:((1062,792),10)}

def curve(pts,k=14):
    pts=np.array(pts); n=len(pts); out=[]
    for j in range(n):
        a,b,c,d=pts[j-1],pts[j],pts[(j+1)%n],pts[(j+2)%n]
        for t in np.linspace(0,1,k,endpoint=False):
            out.append(.5*((2*b)+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3))
    return out
# neck outline in crop coordinates: crest, behind the ears, throat, chest, then back inside the body
NECK={202:[(1030,425),(1085,405),(1105,500),(1060,535),(1010,480)],
206:[(1020,412),(1095,385),(1120,480),(1080,505),(1030,520),(1000,480)],
210:[(1020,398),(1100,365),(1130,455),(1092,490),(1040,518),(1000,470)],
214:[(1015,385),(1105,332),(1138,425),(1102,458),(1055,495),(1000,440)],
218:[(1015,362),(1100,298),(1138,388),(1104,424),(1060,470),(1000,420)],
222:[(1010,335),(1090,265),(1130,355),(1096,396),(1060,440),(1000,390)],
226:[(1010,315),(1075,250),(1116,335),(1082,375),(1050,400),(1000,350)],
230:[(1000,290),(1050,240),(1092,320),(1050,348),(1010,330)]}
for n,i in enumerate(IDS):
    p=F[i]
    if i in PAWS:
        q,ang=PAWS[i]; q=at(i,q); M=cv2.getRotationMatrix2D((float(paw0[0]),float(paw0[1])),-ang,1.0); M[:,2]+=q-paw0
        p=over(p,np.clip(warp(PAW,M),0,1))
    if i in PITCH:
        c=at(i,K[i][1]); ang=PITCH[i]
        # take the old head away: everything in front of the collar and above the throat
        d=np.radians(ang+8); fx,fy=np.cos(d),np.sin(d)
        back=c-np.array([fx,fy])*2
        n1=np.array([-fy,fx])
        cut=[back-n1*110,back-n1*110+np.array([fx,fy])*420,back+n1*70+np.array([fx,fy])*420,back+n1*70]
        p=p*(1-poly(cut,3))[...,None]
        M=cv2.getRotationMatrix2D((float(hc[0]),float(hc[1])),-ang,1.0); M[:,2]+=c-hc
        head=np.clip(warp(HEAD,M),0,1)
        if i in NECK:
            # the side of the neck and chest that was out of shot: smooth dark fur, lit like the rest
            m=poly(curve(local(i,NECK[i])),1.5)
            yy=np.linspace(0,1,H)[:,None]; top=min(q[1] for q in local(i,NECK[i])); bot=max(q[1] for q in local(i,NECK[i]))
            v=np.clip((np.arange(H)[:,None]-top)/(bot-top),0,1)
            rng=np.random.default_rng(i); grain=cv2.GaussianBlur(rng.normal(0,1,(H,W)).astype(np.float32),(0,0),sigmaX=5,sigmaY=1.6)*.05
            lum=(.085-.045*v+grain*.25)[...,None]*np.array([1.02,.95,1.0]); fur=np.dstack([np.clip(lum,0,1)*m[...,None],m]).astype(np.float32)
            p=over(p,fur)
        p=over(head,p)
    np.save(f'norm/{n:02d}.npy',p.astype(np.float32))

EYE={162:((778,447),(848,497)),166:((825,458),(912,513)),170:((870,468),(958,520)),174:((921,478),(1006,520)),178:((967,487),(1056,534))}
marks=[]
for i in IDS:
    if i in PITCH:
        c=at(i,K[i][1]); d=np.radians(PITCH[i]); rot=np.array([[np.cos(d),-np.sin(d)],[np.sin(d),np.cos(d)]])
        marks.append([c+rot@(at(HS,q)-hc) for q in EYE[HS]])
    else: marks.append([at(i,q) for q in EYE[i]])
np.save('norm/marks.npy',np.array(marks)); np.save('norm/pitch.npy',np.array([PITCH.get(i,2) for i in IDS]))
ground=[MY+K[i][4] for i in IDS]
np.save('norm/ground.npy',np.array(ground));
np.save('norm/rump.npy',np.array([at(i,K[i][0]) for i in IDS])); np.save('norm/collar.npy',np.array([at(i,K[i][1]) for i in IDS]))
cells=[]
for n in range(len(IDS)):
    p=np.load(f'norm/{n:02d}.npy'); g=(p[...,:3]**1+np.array([.45,.6,.7])*(1-p[...,3:4])); g=np.clip(g,0,1)**.75
    g=(g*255).astype(np.uint8).copy(); cv2.line(g,(0,ground[n]),(W,ground[n]),(60,60,200),2); cv2.putText(g,f'{n} #{IDS[n]}',(20,50),0,1.5,(0,0,160),3); cells.append(cv2.resize(g,(600,328),interpolation=cv2.INTER_AREA))
while len(cells)%3: cells.append(np.zeros_like(cells[0]))
cv2.imwrite('norm.jpg',np.vstack([np.hstack(cells[k:k+3]) for k in range(0,len(cells),3)]),[1,88])
