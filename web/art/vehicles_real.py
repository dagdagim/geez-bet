"""Turns the Blender renders of vehicles.py into photographs, and writes the pictures the race uses.
python vehicles_real.py <car|bike> <models folder> <out folder> [numbers, such as 1,2]

Each render goes through Stable Diffusion 1.5 (Realistic Vision 5.1) image to image, held to its shape by the tile
ControlNet and sped up by the LCM LoRA, so paint, rubber, carbon and the rider's suit look real and the shapes and
wheel positions stay where vehicles.py measured them. The models folder holds rv/, tile/, lcm/ and vae/.
The outline comes from the render's own alpha, and the number is copied back from the render, where it is exact."""
import sys, os, json, time, numpy as np, torch
from PIL import Image, ImageFilter
from diffusers import StableDiffusionControlNetImg2ImgPipeline, ControlNetModel, AutoencoderKL, LCMScheduler

KIND, MODELS, OUT = sys.argv[1], sys.argv[2].rstrip('/') + '/', sys.argv[3].rstrip('/') + '/'
NUMBERS = [int(n) for n in sys.argv[4].split(',')] if len(sys.argv) > 4 else range(1, 7)
HERE = os.path.dirname(os.path.abspath(__file__)).replace('\\', '/') + '/render/'
os.makedirs(OUT, exist_ok=True)
torch.set_num_threads(os.cpu_count() or 8)

COLOURS = {1: 'red and white', 2: 'blue and orange', 3: 'white and navy blue', 4: 'black and gold', 5: 'orange and black',
           6: 'green and white'}
if KIND == 'car':
    WIDTH, STRENGTH, CONTROL = 1344, .45, .8
    WORDS = '{c} GT race car, number {n}, glossy paint, carbon fibre wing, racing slick tyres, alloy wheels'
else:
    WIDTH, STRENGTH, CONTROL = 896, .55, .75
    WORDS = ('{c} superbike racing motorcycle, number {n}, a real professional rider in a {c} leather racing suit and full face '
             'helmet, tucked in, gloves, racing boots, alloy wheels, slick tyres')
# Bikes: a second, closer and freer pass on the rider alone, where the first leaves too little of a person. It is kept
# only where render/bike-rider.png (vehicles.py bike rider) shows the rider, so the bike stays as it was.
RIDER = (300, 40, 700, 400)                                                    # in render pixels: left, top, right, bottom
RIDER_WORDS = ('close-up photograph of a professional motorcycle racer tucked down on a superbike, {c} leather racing suit '
               'with knee sliders and shoulder armour, seams and creases in the leather, matching full face helmet with a '
               'dark visor, leather gloves, racing boots, sharp focus, highly detailed, realistic')
NEG = 'cartoon, toy, plastic, 3d render, cgi, clay, painting, drawing, blurry, deformed, extra limbs, text, watermark, logo'

cn = ControlNetModel.from_pretrained(MODELS + 'tile')
pipe = StableDiffusionControlNetImg2ImgPipeline.from_pretrained(
    MODELS + 'rv', controlnet=cn, vae=AutoencoderKL.from_pretrained(MODELS + 'vae'),
    safety_checker=None, requires_safety_checker=False, feature_extractor=None)
pipe.scheduler = LCMScheduler.from_config(pipe.scheduler.config)
pipe.load_lora_weights(MODELS + 'lcm'); pipe.fuse_lora(); pipe.set_progress_bar_config(disable=True)
meta = json.load(open(HERE + KIND + '.json'))

# Where the number is painted, in render pixels. Every car has the same body and every bike the same fairing, so it is
# the same place on all six: the white disc on a car's door; the white panels low on a bike's fairing and on its tail.
DISCS = {'car': [(748, 272, 61)], 'bike': []}
BOXES = {'car': [], 'bike': [[(502, 343), (607, 341), (600, 437), (494, 437)], [(150, 167), (245, 178), (230, 220), (153, 206)]]}

def number_mask(w, h):
    from PIL import ImageDraw
    m = Image.new('L', (w, h), 0); d = ImageDraw.Draw(m)
    for x, y, r in DISCS[KIND]: d.ellipse([x - r, y - r, x + r, y + r], fill=255)
    for box in BOXES[KIND]: d.polygon(box, fill=255)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(1.5)), np.float32)[..., None] / 255

for n in NUMBERS:
    t = time.time()
    c = np.asarray(Image.open(f'{HERE}{KIND}-{n}.png').convert('RGBA')).astype(np.float32)
    h, w = c.shape[:2]; rgb, a = c[..., :3], c[..., 3:] / 255
    grey = (rgb * a + np.array([70, 72, 78]) * (1 - a)).astype(np.uint8)       # SD likes a plain backdrop better than none
    H = int(round(WIDTH * h / w / 8)) * 8
    im = Image.fromarray(grey).resize((WIDTH, H), Image.LANCZOS)
    done = f'{HERE}{KIND}-{n}-sd.png'                                          # kept, so the rest can be redone quickly
    o = Image.open(done).convert('RGB') if os.path.exists(done) else pipe(f'professional motorsport photograph, {WORDS.format(c=COLOURS[n], n=n)}, sharp focus, highly detailed, realistic, '
             '8k, plain dark grey background', negative_prompt=NEG, image=im, control_image=im, strength=STRENGTH,
             num_inference_steps=8, guidance_scale=1.2, controlnet_conditioning_scale=CONTROL,
             generator=torch.Generator().manual_seed(5)).images[0]
    o.save(done)
    photo = np.asarray(o.resize((w, h), Image.LANCZOS)).astype(np.float32)
    if KIND == 'bike':
        x0, y0, x1, y1 = RIDER
        done = f'{HERE}{KIND}-{n}-rider.png'
        crop = Image.fromarray(photo[y0:y1, x0:x1].clip(0, 255).astype(np.uint8)).resize(((x1 - x0) * 2, (y1 - y0) * 2), Image.LANCZOS)
        r = Image.open(done).convert('RGB') if os.path.exists(done) else pipe(
            RIDER_WORDS.format(c=COLOURS[n]), negative_prompt=NEG, image=crop, control_image=crop, strength=.8,
            num_inference_steps=8, guidance_scale=1.2, controlnet_conditioning_scale=.35,
            generator=torch.Generator().manual_seed(7)).images[0]
        r.save(done)
        r = np.asarray(r.resize((x1 - x0, y1 - y0), Image.LANCZOS)).astype(np.float32)
        # Where the rider is, a little wider, with a soft edge.
        body = Image.open(f'{HERE}{KIND}-rider.png').getchannel('A').crop(RIDER)
        body = body.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(3))
        blend = (np.asarray(body, np.float32) / 255)[..., None]
        photo[y0:y1, x0:x1] = r * blend + photo[y0:y1, x0:x1] * (1 - blend)
    keep = number_mask(w, h)
    photo = photo * (1 - keep) + rgb * keep                                     # the number, exact
    # A light sharpen for the size it is shown at, then the render's outline.
    sharp = np.asarray(Image.fromarray(photo.clip(0, 255).astype(np.uint8)).filter(ImageFilter.UnsharpMask(1.2, 60, 2)))
    out = np.dstack([sharp, (a[..., 0] * 255).clip(0, 255).astype(np.uint8)])
    Image.fromarray(out).save(f'{OUT}{KIND}-{n}.webp', quality=88, alpha_quality=90, method=6)
    print(KIND, n, round(time.time() - t), 's', os.path.getsize(f'{OUT}{KIND}-{n}.webp') // 1024, 'KB', flush=True)

# Where the wheels show, rendered by vehicles.py <kind> mask: the race turns only that.
if os.path.exists(f'{HERE}{KIND}-mask.png'):
    a = np.asarray(Image.open(f'{HERE}{KIND}-mask.png').convert('RGBA'))[..., 3]
    m = np.dstack([np.full(a.shape + (3,), 255, np.uint8), a])
    Image.fromarray(m).save(f'{OUT}{KIND}-mask.webp', lossless=True, method=6)
    print(KIND, 'mask', os.path.getsize(f'{OUT}{KIND}-mask.webp') // 1024, 'KB')
