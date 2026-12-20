"""Cuts the horse and rider out of the 16 photos of Eadweard Muybridge's plate 626, "Horse Annie G. galloping with rider"
(1887, public domain; the full scan is on Wikimedia Commons). Put it at horse/plate626.jpg and the BiRefNet lite
background-removal model at models/lite.onnx, then run horse_cut.py, horse_level.py and horse_coats.py <out folder>."""
import cv2, numpy as np, onnxruntime as ort, time
g=cv2.imread('horse/plate626.jpg')
rows=[(1687,2518),(2602,3404),(3492,4277),(4366,5156)]
cols=[(2524,3614),(3630,4758),(4776,5904),(5922,7026)]
S=ort.InferenceSession('models/lite.onnx',providers=['CPUExecutionProvider']); name=S.get_inputs()[0].name; print(S.get_inputs()[0].shape)
mean=np.array([.485,.456,.406],np.float32); std=np.array([.229,.224,.225],np.float32)
import os; os.makedirs('horse/cut',exist_ok=True); n=0; cells=[]
for a,b in rows:
    for c,d in cols:
        t=time.time(); im=g[a:b,c:d]; h,w=im.shape[:2]
        pad=cv2.copyMakeBorder(im,0,0,0,0,cv2.BORDER_REPLICATE)
        x=cv2.resize(pad,(1024,1024),interpolation=cv2.INTER_AREA)[...,::-1].astype(np.float32)/255
        x=((x-mean)/std).transpose(2,0,1)[None].astype(np.float32)
        y=S.run(None,{name:x})[-1][0,0]
        y=1/(1+np.exp(-y)) if y.min()<-.01 or y.max()>1.01 else y
        m=cv2.resize(y,(w,h),interpolation=cv2.INTER_CUBIC).clip(0,1)
        cv2.imwrite(f'horse/cut/{n:02d}.png',im); cv2.imwrite(f'horse/cut/{n:02d}m.png',(m*255).astype(np.uint8))
        v=im*m[...,None]+np.array([200,120,60])*(1-m[...,None]); cells.append(cv2.resize(v.astype(np.uint8),(560,400))); n+=1
        print(n,(w,h),round(time.time()-t,1),flush=True)
cv2.imwrite('horse/cut.jpg',np.vstack([np.hstack(cells[k:k+4]) for k in range(0,16,4)]))
