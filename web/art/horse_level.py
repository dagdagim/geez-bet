"""Repairs the cut-outs and lines the 16 photos up on the rider and the ground. Saves horse/norm/NN.npz: grey 0-1, alpha."""
import cv2, numpy as np
W,H,AX,GY=1300,920,640,860     # canvas; rider's thigh at x=AX; ground at y=GY
KNEE={0:[(0,-40),(40,-25),(52,20),(48,90),(8,90)],11:[(-10,-50),(22,-40),(52,-5),(62,45),(58,130),(22,130),(20,40)]}
import os; os.makedirs('horse/norm',exist_ok=True); raw=[]; up=[]
for n in range(16):
    im=cv2.imread(f'horse/cut/{n:02d}.png'); m=cv2.imread(f'horse/cut/{n:02d}m.png',0).astype(np.float32)/255
    L=im.astype(np.float32).mean(2)/255; h,w=L.shape; bg=np.percentile(L[40:h//2],70); soft=cv2.GaussianBlur(L,(0,0),1.6)
    mid=np.zeros_like(L,bool); mid[int(h*.22):int(h*.62),int(w*.42):int(w*.72)]=True
    t=(soft>bg*.70)&(m>.6)&mid; k,lab,st,ce=cv2.connectedComponentsWithStats(cv2.morphologyEx(t.astype(np.uint8),cv2.MORPH_OPEN,np.ones((7,7)))); b=1+np.argmax(st[1:,4]); tx,ty=ce[b]
    if n==11: tx+=8; ty+=22
    d=np.clip((bg*.80-soft)/(bg*.16),0,1); r=np.zeros_like(L)
    r[20:int(ty+110),int(tx-110):int(tx+200)]=d[20:int(ty+110),int(tx-110):int(tx+200)]
    if n in KNEE: cv2.fillPoly(r,[np.int32([(tx+p,ty+q) for p,q in KNEE[n]])],1.)
    a=np.maximum(m,r)
    if n==4:                                           # background seen between arm and thigh
        g=np.zeros_like(L); cv2.fillPoly(g,[np.int32([(tx-2,ty-58),(tx+24,ty-66),(tx+62,ty-34),(tx+66,ty-8),(tx+30,ty-8)])],1.); a=a*(1-g*(1-d))
    k,lab,st,_=cv2.connectedComponentsWithStats((a>.3).astype(np.uint8)); b=1+np.argmax(st[1:,4]); a=a*cv2.dilate((lab==b).astype(np.uint8),np.ones((5,5))); a=np.clip((a-.18)/.64,0,1)
    raw.append((L,a,tx,ty,bg)); up.append(np.nonzero(a>.5)[0].max()-ty)
up=np.array(up); print(up.round())
for n,v in ((1,424),(2,438),(3,452)): up[n]=v          # nothing touches the ground in these
def place(n,dx=0.):
    L,a,tx,ty,bg=raw[n]; M=np.float32([[1,0,AX-tx+dx],[0,1,GY-up[n]-ty]])
    return cv2.warpAffine(L/bg,M,(W,H),flags=cv2.INTER_CUBIC),cv2.warpAffine(a,M,(W,H),flags=cv2.INTER_LINEAR)
dx=np.zeros(16)
def top(a,n):                                          # the rider above the waist
    y=int(GY-up[n]); return a[y-270:y-40,AX-150:AX+120]
for _ in range(3):
    T=np.mean([top(place(n,dx[n])[1],n) for n in range(16)],0).astype(np.float32)
    for n in range(16):
        s=[float((top(place(n,q)[1],n)*T).sum()) for q in range(-24,25,2)]; dx[n]=np.arange(-24,25,2)[int(np.argmax(s))]
    dx-=dx.mean()
print(dx.round())
cells=[]; rid=[]
for n in range(16):
    L,a=place(n,dx[n]); np.savez(f'horse/norm/{n:02d}.npz',L=L,a=a)
    v=np.clip(L*a+(1-a)*np.float32(.35),0,1); v=cv2.cvtColor((v**.7*255).astype(np.uint8),cv2.COLOR_GRAY2BGR)
    for x in range(0,W,100): cv2.line(v,(x,0),(x,H),(90,130,60) if x%500 else (60,60,220),1)
    for y in range(0,H,100): cv2.line(v,(0,y),(W,y),(90,130,60) if y%500 else (60,60,220),1)
    cv2.line(v,(0,GY),(W,GY),(0,200,255),2); cv2.putText(v,str(n),(15,60),0,2,(255,255,255),3); cells.append(cv2.resize(v,(650,460),interpolation=cv2.INTER_AREA)); c=v[100:520,520:940]; cv2.putText(c,str(n),(10,40),0,1.2,(255,255,255),2); rid.append(c)
for i in (0,1): cv2.imwrite(f'horse/grid{i}.jpg',np.vstack([np.hstack(cells[k:k+3]) for k in range(i*8,i*8+6,3)]+[np.hstack(cells[i*8+6:i*8+8]+[np.zeros_like(cells[0])])]))
cv2.imwrite('horse/rider.jpg',np.vstack([np.hstack(rid[k:k+4]) for k in range(0,16,4)]))
