"""Cuts the frames from horse_real.py out of their grey ground and puts them back in the eight sheets.
python horse_sheet.py <frames folder> <sheets folder> <out folder>
The printed number is put back on each cloth, as the model can turn a 1 into a 7; horse_coats.py leaves its place in horse/.
Uses the BiRefNet lite background-removal model at models/lite.onnx, as horse_cut.py does."""
import sys, os
import cv2, numpy as np, onnxruntime as ort
from PIL import Image
src, old, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
S = ort.InferenceSession('models/lite.onnx', providers=['CPUExecutionProvider']); name = S.get_inputs()[0].name
mean = np.array([.485, .456, .406], np.float32); std = np.array([.229, .224, .225], np.float32)
def mask(bgr):
    h, w = bgr.shape[:2]
    x = cv2.resize(bgr, (1024, 1024), interpolation=cv2.INTER_AREA)[..., ::-1].astype(np.float32) / 255
    y = S.run(None, {name: ((x - mean) / std).transpose(2, 0, 1)[None].astype(np.float32)})[-1][0, 0]
    y = 1 / (1 + np.exp(-y)) if y.min() < -.01 or y.max() > 1.01 else y
    return cv2.resize(y, (w, h), interpolation=cv2.INTER_CUBIC).clip(0, 1)
def number(new, old, n, f):
    z = np.load(f'horse/number-{n}-{f:02d}.npz'); d, b = z['digit'][..., None], z['cloth'][..., None]
    plain = (b[..., 0] > .9) & (d[..., 0] < .04)
    old = old + (np.median(new[plain], 0) - np.median(old[plain], 0)) * (1 - d)   # the new cloth's colour, the old ink
    return (new * (1 - b) + old * b).clip(0, 1)
for n in range(1, 9):
    sheet = np.array(Image.open(f'{old}/horse-{n}.webp').convert('RGBA'))
    H, W = sheet.shape[:2]; ch, cw = H // 4, W // 4
    for f in range(16):
        p = f'{src}/f-{n}-{f:02d}.png'
        if not os.path.exists(p): continue
        q = cv2.imread(p, -1); bgr = q[..., :3]; m = mask(bgr)
        # keep only what lies near the old horse, so nothing the model added far away comes along
        near = cv2.dilate((q[..., 3] > 12).astype(np.uint8), np.ones((25, 25), np.uint8)).astype(np.float32)
        a = m * cv2.GaussianBlur(near, (0, 0), 4); a = np.where(a < .04, 0, a)
        r, k = divmod(f, 4); was = sheet[r * ch:(r + 1) * ch, k * cw:(k + 1) * cw, 2::-1].astype(np.float32) / 255
        c = number(bgr.astype(np.float32) / 255, was, n, f); bg = (m < .02) & (near < .5)
        ground = np.median(c[bg], 0) if bg.sum() > 100 else np.float32([.5, .5, .5])
        # take the grey ground back out of the soft edges
        rgb = np.where(a[..., None] > .05, (c - ground * (1 - a[..., None])) / np.maximum(a[..., None], .05), c).clip(0, 1)
        sheet[r * ch:(r + 1) * ch, k * cw:(k + 1) * cw] = (np.dstack([rgb[..., ::-1], a]) * 255 + .5).astype(np.uint8)
    sheet[..., :3] = np.where(sheet[..., 3:] > 0, sheet[..., :3], 0)
    f = f'{out}/horse-{n}.webp'; Image.fromarray(sheet, 'RGBA').save(f, quality=80, alpha_quality=85, method=6)
    print(n, os.path.getsize(f) // 1024, 'KB', flush=True)
