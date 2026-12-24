"""Cuts the motorbikes out of the photographs vehicles_real.py made, and writes the pictures the race uses.
python bike_cut.py <BiRefNet lite .onnx> <out folder> [numbers, such as 1,2]

The photo pass is free enough that its outline is no longer quite the render's, so the outline comes from the BiRefNet
lite background-removal model instead (as horse_cut.py uses it). Inside each wheel, as render/bike.json places them, the
picture is made solid, so the gaps between the spokes turn with the wheel instead of letting the track through in
patches. Under the bike goes the render's own soft shadow. Also writes bikes.jpg: all of them on the track, to look at."""
import sys, os, json, numpy as np, onnxruntime as ort
from PIL import Image, ImageFilter
from scipy import ndimage

MODEL, OUT = sys.argv[1], sys.argv[2].rstrip('/') + '/'
NUMBERS = [int(n) for n in sys.argv[3].split(',')] if len(sys.argv) > 3 else range(1, 16)
HERE = os.path.dirname(os.path.abspath(__file__)).replace('\\', '/') + '/'
os.makedirs(OUT, exist_ok=True)
meta = json.load(open(HERE + 'render/bike.json'))
W, H, GROUND = meta['width'], meta['height'], meta['ground']

session = ort.InferenceSession(MODEL, providers=['CPUExecutionProvider']); name = session.get_inputs()[0].name
MEAN = np.array([.485, .456, .406], np.float32); STD = np.array([.229, .224, .225], np.float32)

def matte(im):
    x = np.asarray(im.resize((1024, 1024), Image.LANCZOS), np.float32) / 255
    y = session.run(None, {name: ((x - MEAN) / STD).transpose(2, 0, 1)[None].astype(np.float32)})[-1][0, 0]
    if y.min() < -.01 or y.max() > 1.01: y = 1 / (1 + np.exp(-y))
    return np.asarray(Image.fromarray((y.clip(0, 1) * 255).astype(np.uint8)).resize(im.size, Image.BICUBIC), np.float32) / 255

yy, xx = np.mgrid[:H, :W]
wheels = np.zeros((H, W), np.float32)
for w in meta['wheels']:                                                   # solid to just inside the tyre's edge
    d = np.hypot(xx - w['x'], yy - w['y'])
    wheels = np.maximum(wheels, np.clip(w['r'] * .97 - d, 0, 1))

track = Image.open(HERE + '../public/race/asphalt.webp').convert('RGB').resize((W, H))
sheet = Image.new('RGB', (W // 2 * 3, H // 2 * ((max(NUMBERS) + 2) // 3)), (128, 128, 128))
for n in NUMBERS:
    photo = Image.open(f'{HERE}render/bike-{n}-sd.png').convert('RGB').resize((W, H), Image.LANCZOS)
    body = matte(photo)
    body = np.maximum(body, wheels)
    # Small holes the model leaves in the bodywork; real gaps, such as under the seat, are larger and stay.
    solid = body > .5
    holes = ndimage.binary_fill_holes(solid) & ~solid
    lab, count = ndimage.label(holes)
    if count:
        sizes = ndimage.sum(holes, lab, range(1, count + 1))
        body = np.maximum(body, np.isin(lab, 1 + np.nonzero(sizes < 250)[0]).astype(np.float32))
    render = np.asarray(Image.open(f'{HERE}render/bike-{n}.png').getchannel('A').resize((W, H), Image.LANCZOS), np.float32) / 255
    shadow = ndimage.gaussian_filter(np.where(yy > GROUND - 30, render, 0) * .75, 2) * (1 - body)
    alpha = body + shadow * (1 - body)
    rgb = np.asarray(photo.filter(ImageFilter.UnsharpMask(1.2, 60, 2)), np.float32)
    rgb = rgb * body[..., None] / np.maximum(alpha, 1e-3)[..., None]          # the shadow is black
    out = Image.fromarray(np.dstack([rgb.clip(0, 255), (alpha * 255).clip(0, 255)]).astype(np.uint8))
    out.save(f'{OUT}bike-{n}.webp', quality=88, alpha_quality=90, method=6)
    on = track.copy(); on.paste(out, (0, 0), out)
    sheet.paste(on.resize((W // 2, H // 2), Image.LANCZOS), (((n - 1) % 3) * (W // 2), ((n - 1) // 3) * (H // 2)))
    print('bike', n, os.path.getsize(f'{OUT}bike-{n}.webp') // 1024, 'KB', flush=True)
sheet.save(OUT + 'bikes.jpg', quality=85)
