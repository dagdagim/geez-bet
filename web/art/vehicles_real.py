"""Turns the Blender renders of vehicles.py into photographs, and writes the pictures the race uses.
python vehicles_real.py <car|bike> <models folder> <out folder> [numbers, such as 1,2]

Each render goes through Stable Diffusion 1.5 (Realistic Vision 5.1) image to image, held to its shape by the tile
ControlNet and sped up by the LCM LoRA, so paint, rubber, carbon and the rider's suit look real and the shapes and
wheel positions stay where vehicles.py measured them. The models folder holds rv/, tile/, lcm/ and vae/.
Cars: the outline comes from the render's own alpha, and the number is copied back from the render, where it is exact.
Bikes: a freer pass, so the rider comes out as a real person and not a doll, which can move the outline a little; it
writes render/bike-N-sd.png only, and bike_cut.py cuts each one out and writes the pictures the race uses."""
import sys, os, json, time, numpy as np, torch
from PIL import Image, ImageFilter
from diffusers import StableDiffusionControlNetImg2ImgPipeline, ControlNetModel, AutoencoderKL, LCMScheduler

KIND, MODELS, OUT = sys.argv[1], sys.argv[2].rstrip('/') + '/', sys.argv[3].rstrip('/') + '/'
NUMBERS = [int(n) for n in sys.argv[4].split(',')] if len(sys.argv) > 4 else range(1, 16)
HERE = os.path.dirname(os.path.abspath(__file__)).replace('\\', '/') + '/render/'
os.makedirs(OUT, exist_ok=True)
torch.set_num_threads(os.cpu_count() or 8)

COLOURS = {1: 'red and white', 2: 'blue and orange', 3: 'white and navy blue', 4: 'black and gold', 5: 'orange and black',
           6: 'green and white', 7: 'yellow and black', 8: 'purple and white', 9: 'pink and black', 10: 'sky blue and white',
           11: 'maroon and gold', 12: 'teal and white', 13: 'lime green and black', 14: 'silver and red', 15: 'navy blue and red'}
# The rider's leathers are dark with panels in the team's colours (white on the black bike), and his helmet is in the
# second colour: vehicles.py paints him so, to stand out from his bike.
SUIT = {1: 'black leather racing suit with red shoulders, white helmet', 2: 'black leather racing suit with blue shoulders, orange helmet',
        3: 'black leather racing suit with white shoulders, navy blue helmet', 4: 'white leather racing suit with black shoulders, gold helmet',
        5: 'black leather racing suit with orange shoulders, black helmet', 6: 'black leather racing suit with green shoulders, white helmet',
        7: 'black leather racing suit with yellow shoulders, black helmet', 8: 'black leather racing suit with purple shoulders, white helmet',
        9: 'black leather racing suit with pink shoulders, black helmet', 10: 'black leather racing suit with sky blue shoulders, white helmet',
        11: 'black leather racing suit with maroon shoulders, gold helmet', 12: 'black leather racing suit with teal shoulders, white helmet',
        13: 'black leather racing suit with lime green shoulders, black helmet', 14: 'black leather racing suit with silver shoulders, red helmet',
        15: 'white leather racing suit with navy blue shoulders, red helmet'}
if KIND == 'car':
    # Free enough that paint, carbon and rubber read as a photograph and not a model; held enough that the wheels stay
    # where the race turns them and the outline stays the render's.
    WIDTH, STRENGTH, CONTROL = 1344, .55, .7
else:
    # Any closer to the render and the rider stays a doll; any freer and the wheels leave the places the race turns.
    WIDTH, STRENGTH, CONTROL = 896, .65, .5
NEG = ('cartoon, toy, plastic, 3d render, cgi, clay, mannequin, robot, doll, action figure, painting, drawing, illustration, '
       'anime, blurry, deformed, extra limbs, text, watermark, logo')

def words(n):
    if KIND == 'car':
        return (f'professional motorsport photograph, side view of a real {COLOURS[n]} GT3 endurance race car on a race track, '
                f'number {n}, sponsor decals, glossy paint, carbon fibre splitter and rear wing, racing slick tyres, '
                'centre lock wheels, sharp focus, DSLR, highly detailed, plain dark grey background')
    # Kept under CLIP's 77 tokens, so the backdrop is still read.
    return (f'professional motorsport photograph, side view of a real human motorcycle racer riding a {COLOURS[n]} superbike '
            f'on a race track, tucked down behind the windscreen, {SUIT[n]} with a mirrored visor, gloves, racing boots, '
            f'real person, number {n}, sharp focus, DSLR, plain dark grey background')

cn = ControlNetModel.from_pretrained(MODELS + 'tile')
pipe = StableDiffusionControlNetImg2ImgPipeline.from_pretrained(
    MODELS + 'rv', controlnet=cn, vae=AutoencoderKL.from_pretrained(MODELS + 'vae'),
    safety_checker=None, requires_safety_checker=False, feature_extractor=None)
pipe.scheduler = LCMScheduler.from_config(pipe.scheduler.config)
pipe.load_lora_weights(MODELS + 'lcm'); pipe.fuse_lora(); pipe.set_progress_bar_config(disable=True)
meta = json.load(open(HERE + KIND + '.json'))

# Where the number is painted, in render pixels. Every car has the same body and every bike the same fairing, so it is
# the same place on all of them: the white disc on a car's door and the sponsor's black box before it. The photo pass
# would scramble their writing.
DISCS = {'car': [(749, 289, 60)], 'bike': []}
BOXES = {'car': [[(470, 290), (619, 290), (619, 331), (470, 331)]], 'bike': []}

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
    o = Image.open(done).convert('RGB') if os.path.exists(done) else pipe(words(n), negative_prompt=NEG, image=im, control_image=im, strength=STRENGTH,
             num_inference_steps=8, guidance_scale=1.2, controlnet_conditioning_scale=CONTROL,
             generator=torch.Generator().manual_seed(5)).images[0]
    o.save(done)
    if KIND == 'bike':
        print(KIND, n, round(time.time() - t), 's', flush=True)
        continue                                                               # bike_cut.py does the rest
    photo = np.asarray(o.resize((w, h), Image.LANCZOS)).astype(np.float32)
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
