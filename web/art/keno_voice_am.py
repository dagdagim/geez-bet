"""Records the Amharic Keno caller: python keno_voice_am.py <numbers-am.mp3> <keno-clips-am.json>

Uses OmniVoice Amharic (Apache 2.0; its audio tokenizer has the Boson Higgs Audio 2 Community License), put in
omni/am with audio_tokenizer/ inside it. am/voice.wav is the voice to copy, saying VOICE_SAYS. Lines are kept in
am/lines/, so it carries on where it stopped: delete one to record it again. One file holds every line; the json says
where each one starts and how long it is. Balls come 1.1 seconds apart, so no number may take longer than MOST."""
import sys, os, json, subprocess, numpy as np, soundfile as sf

SR, MOST = 24000, 1.0
VOICE_SAYS = 'አንድ። ሁለት። ሦስት። አራት። አምስት።'
ONES = ' አንድ ሁለት ሦስት አራት አምስት ስድስት ሰባት ስምንት ዘጠኝ'.split(' ')
TENS = ['', 'አስራ', 'ሃያ', 'ሠላሳ', 'አርባ', 'ሃምሳ', 'ስልሳ', 'ሰባ', 'ሰማንያ']


def words(n): return 'አስር' if n == 10 else ' '.join(w for w in (TENS[n // 10], ONES[n % 10]) if w)
def seconds(text):
    # A one-word number is left to take its own time: squeezed into a short slot, the model gives a hum, not a word.
    return None if ' ' not in text else min(MOST, max(.62, .34 + .1 * len(text.replace(' ', ''))))


def spoken(a):
    """Speech has sharp peaks over its average loudness; the hum the model gives when it fails is flat."""
    a = np.asarray(a, np.float64).squeeze(); return np.abs(a).max() / max(np.sqrt(np.mean(a ** 2)), 1e-9) > 5


LINES = {'start': ('አሁን ቁጥሮቹ ይወጣሉ።', None), 'end': ('ሃያዎቹም ቁጥሮች ወጥተዋል።', None)}
LINES |= {str(n): (words(n) + '።', seconds(words(n))) for n in range(1, 81)}
missing = [key for key in LINES if not os.path.exists(f'am/lines/{key}.wav')]
if missing:
    import torch
    from omnivoice import OmniVoice, OmniVoiceGenerationConfig as Config
    os.makedirs('am/lines', exist_ok=True)
    model = OmniVoice.from_pretrained('omni/am', device_map='cpu', dtype=torch.float32)
    voice = model.create_voice_clone_prompt('am/voice.wav', VOICE_SAYS)
    for key in missing:
        text, long = LINES[key]
        for seed in range(1, 9):                                         # another try for a line that came out as a hum
            torch.manual_seed(seed)
            a = model.generate(text=text, language='Amharic', voice_clone_prompt=voice, duration=long,
                               generation_config=Config(num_step=16, guidance_scale=2., pad_duration=0., fade_duration=.02))[0]
            if spoken(a): break
        sf.write(f'am/lines/{key}.wav', np.asarray(a).squeeze(), SR); print(key, 'seed', seed, 'spoken', spoken(a), flush=True)


def tidy(key):
    a = sf.read(f'am/lines/{key}.wav')[0]; a = a / np.abs(a).max()
    loud = np.nonzero(np.abs(a) > .02)[0]
    a = a[max(0, loud[0] - 240):loud[-1] + 900]
    a[-600:] *= np.linspace(1, 0, 600)
    return a / np.sqrt(np.mean(a[np.abs(a) > .05] ** 2)) * .16


at, parts, spans, gap = 0., [], {}, np.zeros(int(.25 * SR))
for key in LINES:
    a = tidy(key)
    if key.isdigit() and len(a) / SR > MOST:                            # a word left to its own time can run long:
        n = int(MOST * SR); a = np.interp(np.arange(n) * len(a) / n, np.arange(len(a)), a)   # a little quicker
    if key.isdigit() and not spoken(sf.read(f'am/lines/{key}.wav')[0]): print(key, 'may be a hum: listen to it', flush=True)
    spans[key] = [round(at, 3), round(len(a) / SR, 3)]
    parts += [a, gap]; at += (len(a) + len(gap)) / SR
sf.write('am/numbers.wav', np.concatenate(parts).astype(np.float32), SR)
import imageio_ffmpeg
fx = 'highpass=f=90,acompressor=threshold=-22dB:ratio=4:attack=3:release=70:makeup=3,equalizer=f=2600:t=q:w=1.1:g=3,alimiter=limit=.9'
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-y', '-loglevel', 'error', '-i', 'am/numbers.wav', '-af', fx,
                '-ac', '1', '-ar', str(SR), '-b:a', '48k', sys.argv[1]], check=True)
json.dump(spans, open(sys.argv[2], 'w'))
print('longest number', max(s[1] for key, s in spans.items() if key.isdigit()), 'total', round(at, 1))
