"""Gives the horse frames photo detail: real muscle, coat and jockeys.  Run after horse_coats.py.
python horse_real.py <sheets folder> <frames folder>   (then horse_sheet.py)

Each of the 16 frames of each horse goes lightly through Stable Diffusion 1.5 (img2img, strength 0.45), held to its
shape by ControlNet tile, so the gallop, the silks and the number cloth stay as they are. Put these in sd/:
  sd/rv    SG161222/Realistic_Vision_V5.1_noVAE  (CreativeML OpenRAIL-M)
  sd/tile  lllyasviel/control_v11f1e_sd15_tile   (OpenRAIL)
  sd/lcm   latent-consistency/lcm-lora-sdv1-5    (OpenRAIL++), for 8 steps instead of 30
  sd/vae   stabilityai/sd-vae-ft-mse             (MIT)
Needs torch, diffusers and peft. About 90 seconds a frame on a laptop CPU; frames already made are skipped."""
import sys, os, time
import numpy as np, torch
from PIL import Image
from diffusers import StableDiffusionControlNetImg2ImgPipeline, ControlNetModel, AutoencoderKL, LCMScheduler
sheets, out = sys.argv[1:3]
STRENGTH, WIDTH = 0.45, 576
COAT = {1: 'bay', 2: 'dark bay', 3: 'chestnut', 4: 'grey', 5: 'black', 6: 'light bay', 7: 'liver chestnut', 8: 'steel grey'}
SILK = {1: 'red', 2: 'white', 3: 'blue', 4: 'yellow', 5: 'green', 6: 'black', 7: 'orange', 8: 'pink'}
NEG = 'cartoon, painting, drawing, illustration, 3d render, blurry, deformed, extra legs, text, watermark'
def say(n): return (f'professional sports photograph, side view of a galloping {COAT[n]} thoroughbred racehorse, '
                    f'jockey in {SILK[n]} silks and helmet, shiny muscular horse, detailed coat, realistic skin, sharp focus, '
                    'plain grey background, 8k, photo')
torch.set_num_threads(max(1, (os.cpu_count() or 4) - 2))
cn = ControlNetModel.from_pretrained('sd/tile')
p = StableDiffusionControlNetImg2ImgPipeline.from_pretrained('sd/rv', controlnet=cn, vae=AutoencoderKL.from_pretrained('sd/vae'),
                                                             safety_checker=None, requires_safety_checker=False, feature_extractor=None)
p.scheduler = LCMScheduler.from_config(p.scheduler.config)
p.load_lora_weights('sd/lcm'); p.fuse_lora(); p.set_progress_bar_config(disable=True)
os.makedirs(out, exist_ok=True)
for n in range(1, 9):
    sheet = np.array(Image.open(f'{sheets}/horse-{n}.webp').convert('RGBA'))
    H, W = sheet.shape[:2]; ch, cw = H // 4, W // 4
    for f in range(16):
        name = f'{out}/f-{n}-{f:02d}.png'
        if os.path.exists(name): continue
        t = time.time()
        c = sheet[(f // 4) * ch:(f // 4 + 1) * ch, (f % 4) * cw:(f % 4 + 1) * cw]
        a = c[..., 3:].astype(np.float32) / 255
        im = Image.fromarray((c[..., :3] * a + 128 * (1 - a)).astype(np.uint8)).resize((WIDTH, int(round(WIDTH * ch / cw / 8)) * 8), Image.BICUBIC)
        o = p(say(n), negative_prompt=NEG, image=im, control_image=im, strength=STRENGTH, num_inference_steps=8, guidance_scale=1.2,
              controlnet_conditioning_scale=0.9, generator=torch.Generator().manual_seed(7)).images[0]
        Image.fromarray(np.concatenate([np.array(o.resize((cw, ch), Image.LANCZOS)), c[..., 3:]], 2)).save(name)
        print(n, f, round(time.time() - t), 's', flush=True)
