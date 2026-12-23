"""Grades the renders and writes the images the race uses.  python post.py <out folder> [horses|motor]
Motor races share the horses' stadium and infield, so for them only the wall is made here."""
import cv2, numpy as np, sys, os
from PIL import Image
out = sys.argv[1]+'/'
P = 'h-' if 'horses' in sys.argv else 'm-' if 'motor' in sys.argv else ''  # each track has its own pictures
def load(n): i = cv2.imread(f'render/{n}.png', -1).astype(np.float32)/255; return i[..., :3], i[..., 3:]
def save(n, rgb, a=None, q=82):
    x = np.clip(rgb, 0, 1)[..., ::-1]; x = x if a is None else np.dstack([np.where(a > .003, x, 0), np.clip(a, 0, 1)])
    p = f'{out}{n}.webp'; Image.fromarray((x*255+.5).astype(np.uint8)).save(p, quality=q, alpha_quality=90, method=6); print(n, x.shape, os.path.getsize(p)//1024, 'KB')
def wrapblur(x, sx, sy): m = int(max(sx, sy)*4)+2; y = np.concatenate([x[:, -m:], x, x[:, :m]], 1); return cv2.GaussianBlur(y, (0, 0), sigmaX=sx, sigmaY=sy)[:, m:-m]
def bloom(x, lo, sizes, blur=lambda v, s: cv2.GaussianBlur(v, (0, 0), s)):
    hot = np.clip((x-lo)/(1-lo), 0, 1)**1.5
    for s, k in sizes: x = 1-(1-x)*(1-np.clip(blur(hot, s)*k, 0, 1))
    return x
def rails():
    rgb, a = load(P+'rail'); save(P+'rail', rgb, a, 84)
    p = np.dstack([rgb*a, a]); big = np.tile(p, (1, 3, 1)); big = cv2.GaussianBlur(big, (0, 0), sigmaX=24, sigmaY=.01)[:, p.shape[1]:2*p.shape[1]]; a2 = big[..., 3:]; save(P+'rail-moving', big[..., :3]/np.maximum(a2, .004), a2, 84)
if P == 'm-': rails(); sys.exit()
# far side of the stadium, with night sky, out-of-focus softness, lamp glow and evening haze
rgb, a = load(P+'strip'); h, w = a.shape[:2]; t = np.linspace(0, 1, h)[:, None, None]
sky = np.array([.125, .062, .040])*(1-t)+np.array([.30, .175, .135])*t
x = rgb*a+sky*(1-a); x = wrapblur(x.astype(np.float32), 1.5, 1.5); wb = lambda v, s: wrapblur(v, s, s)
x = bloom(x, .72, ((5, .55), (22, .9), (70, 1.3)), wb); haze = np.array([.30, .22, .18])*.10; x = x*.90+haze
x = np.clip((x-.5)*1.06+.5-.015, 0, 1)
save(P+'stadium', x[:, :], q=78)
rgb, a = load(P+'infield'); p = cv2.GaussianBlur(np.dstack([rgb*a, a]), (0, 0), .9); a2 = p[..., 3:]; save(P+'infield', p[..., :3]/np.maximum(a2, .004), a2, 80)
rails()
for n in () if P else ('lure', 'post'): rgb, a = load(n); save(n, rgb, a, 84)
# gates: the five positions share one picture size, stacked top to bottom
cells = [np.dstack(load(f'{P}traps-{n:03d}')) for n in (0, 25, 50, 75, 100)]; print('traps cell', cells[0].shape)
s = np.vstack(cells); f = .8
if P: s[..., 3] *= np.clip((1-np.linspace(0, 1, s.shape[1]))/.25, 0, 1)**1.3  # its long shadow fades out before the picture ends
s[..., :3] *= s[..., 3:]; ch = int(cells[0].shape[0]*f); cw = int(cells[0].shape[1]*f); s = cv2.resize(s, (cw, ch*5), interpolation=cv2.INTER_AREA); save(P+'traps', s[..., :3]/np.maximum(s[..., 3:], .004), s[..., 3:], 80)
if os.path.exists(f'render/{P}hero.png'):
    x = load(P+'hero')[0]; x = bloom(x, .80, ((4, .5), (18, .7), (60, 1.0))); H, W = x.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); v = 1-.34*np.clip(np.hypot((xx-W/2)/(W*.62), (yy-H*.55)/(H*.75))-.55, 0, 1); save(P+'start', np.clip((x*v[..., None]-.5)*1.08+.5, 0, 1), q=82)
# ground: even out blotches so tiles do not show
def ground(src, n, mean, gain, q):
    t = cv2.imread(src).astype(np.float32)/255; big = np.tile(t, (3, 3, 1)); s = t.shape[0]; low = cv2.GaussianBlur(cv2.resize(big, None, fx=.25, fy=.25), (0, 0), 24); low = cv2.resize(low, (3*s, 3*s))[s:2*s, s:2*s]
    t = cv2.resize(t-low, (1024, 1024), interpolation=cv2.INTER_AREA); t = (t-t.mean((0, 1)))*gain+np.array(mean); save(n, t, q=q)
if not P: ground('ph/damp_sand_Diffuse.jpg', 'sand', (.36, .47, .58), 1.5, 80); ground('ph/leafy_grass_Diffuse.jpg', 'grass', (.11, .30, .20), .75, 72)
