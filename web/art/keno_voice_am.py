"""Records the Amharic Keno caller: python keno_voice_am.py <numbers-am.mp3> <keno-clips-am.json>

Uses OmniVoice Amharic (Apache 2.0; its audio tokenizer has the Boson Higgs Audio 2 Community License), put in
omni/am with audio_tokenizer/ inside it. am/voice.wav is the one voice every line copies, saying VOICE_SAYS: a voice
the model designed itself ('female, middle-aged, moderate pitch'), chosen by the site's owner from four. Lines are kept in am/lines/, so it carries on where it stopped: delete
one to record it again. One file holds every line; the json says where each one starts and how long it is. Balls come
1.1 seconds apart, so a number that runs longer than MOST is made quicker, keeping its pitch."""
import sys, os, json, subprocess, numpy as np, soundfile as sf

SR, MOST = 24000, 1.0
VOICE_SAYS = 'ሰላም፣ እንኳን ወደ ኬኖ በደህና መጣችሁ። አሁን ቁጥሮቹ ይወጣሉ። አንድ፣ ሁለት፣ ሦስት፣ አራት፣ አምስት።'
ONES = ' አንድ ሁለት ሦስት አራት አምስት ስድስት ሰባት ስምንት ዘጠኝ'.split(' ')
TENS = ['', 'አስራ', 'ሃያ', 'ሠላሳ', 'አርባ', 'ሃምሳ', 'ስልሳ', 'ሰባ', 'ሰማንያ']


def words(n): return 'አስር' if n == 10 else ' '.join(w for w in (TENS[n // 10], ONES[n % 10]) if w)
def seconds(text):
    # A one-word number is left to take its own time: squeezed into a short slot, the model gives a hum, not a word.
    return None if ' ' not in text else min(MOST, max(.62, .34 + .1 * len(text.replace(' ', ''))))


def spoken(a):
    """Speech has sharp peaks over its average loudness; the hum the model gives when it fails is flat."""
    a = np.asarray(a, np.float64).squeeze(); return np.abs(a).max() / max(np.sqrt(np.mean(a ** 2)), 1e-9) > 5


def pitch(a):
    """The voice's middle pitch in Hz (YIN), or 0 if too little of it is voiced to tell."""
    a = np.asarray(a, np.float64).squeeze(); a = a / max(np.abs(a).max(), 1e-9)
    frame, tmin, tmax, found = int(.04 * SR), int(SR / 400), int(SR / 70), []
    for i in range(0, len(a) - frame - tmax, int(.01 * SR)):
        x = a[i:i + frame + tmax]
        if np.sqrt(np.mean(x[:frame] ** 2)) < .05: continue
        d = np.array([np.sum((x[:frame] - x[t:t + frame]) ** 2) for t in range(1, tmax)])
        d = d * np.arange(1, tmax) / np.maximum(np.cumsum(d), 1e-12)
        low = np.nonzero(d[tmin:] < .2)[0]
        if len(low): found.append(SR / (tmin + low[0] + 1))
    return float(np.median(found)) if len(found) >= 5 else 0.


def same_voice(a, voice_pitch):
    """A line sounds like the voice it copies: speech, not a hum, at about the voice's own pitch. A line with no pitch
    at all is a click and a second of rumble, not a voice: the click alone passes spoken()."""
    p = pitch(a)
    return spoken(a) and p > 0 and abs(p / voice_pitch - 1) < .18


LINES = {'start': ('አሁን ቁጥሮቹ ይወጣሉ።', None), 'end': ('ሃያዎቹም ቁጥሮች ወጥተዋል።', None)}
LINES |= {str(n): (words(n) + '።', seconds(words(n))) for n in range(1, 81)}
missing = [key for key in LINES if not os.path.exists(f'am/lines/{key}.wav')]
if missing:
    import torch
    from omnivoice import OmniVoice, OmniVoiceGenerationConfig as Config
    os.makedirs('am/lines', exist_ok=True)
    model = OmniVoice.from_pretrained('omni/am', device_map='cpu', dtype=torch.float32)
    voice = model.create_voice_clone_prompt('am/voice.wav', VOICE_SAYS)
    voice_pitch = pitch(sf.read('am/voice.wav')[0])
    for key in missing:
        text, long = LINES[key]
        for seed in range(1, 25):                      # the same seed for every line; another only when a line goes wrong
            torch.manual_seed(seed)
            a = model.generate(text=text, language='Amharic', voice_clone_prompt=voice, duration=long,
                               generation_config=Config(num_step=32, guidance_scale=2., pad_duration=0., fade_duration=.02))[0]
            if same_voice(a, voice_pitch): break
        sf.write(f'am/lines/{key}.wav', np.asarray(a).squeeze(), SR)
        print(key, 'seed', seed, 'pitch', round(pitch(a)), 'of', round(voice_pitch), 'spoken', spoken(a), flush=True)


import imageio_ffmpeg
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()


def quicker(a, by):
    """The same line, `by` times quicker, at the same pitch (ffmpeg's atempo)."""
    sf.write('am/slow.wav', a.astype(np.float32), SR)
    subprocess.run([FFMPEG, '-y', '-loglevel', 'error', '-i', 'am/slow.wav', '-af', f'atempo={by:.4f}', 'am/quick.wav'], check=True)
    return sf.read('am/quick.wav')[0]


def tidy(key):
    a = sf.read(f'am/lines/{key}.wav')[0]; a = a / np.abs(a).max()
    loud = np.nonzero(np.abs(a) > .02)[0]
    a = a[max(0, loud[0] - 240):loud[-1] + 900]
    a[-600:] *= np.linspace(1, 0, 600)
    return a / np.sqrt(np.mean(a[np.abs(a) > .05] ** 2)) * .16


at, parts, spans, gap = 0., [], {}, np.zeros(int(.25 * SR))
for key in LINES:
    a = tidy(key)
    if key.isdigit() and len(a) / SR > MOST: a = quicker(a, len(a) / SR / MOST)   # a word left to its own time can run long
    if key.isdigit() and not spoken(sf.read(f'am/lines/{key}.wav')[0]): print(key, 'may be a hum: listen to it', flush=True)
    spans[key] = [round(at, 3), round(len(a) / SR, 3)]
    parts += [a, gap]; at += (len(a) + len(gap)) / SR
sf.write('am/numbers.wav', np.concatenate(parts).astype(np.float32), SR)
# Clean and warm: rumble and hiss out, a little body and presence, even loudness, and a touch of room.
fx = ('highpass=f=80,afftdn=nf=-32,equalizer=f=220:t=q:w=1:g=1.5,equalizer=f=3200:t=q:w=1.2:g=2.5,'
      'acompressor=threshold=-20dB:ratio=3:attack=5:release=90:makeup=2,aecho=0.8:0.6:38:0.1,alimiter=limit=.9')
subprocess.run([FFMPEG, '-y', '-loglevel', 'error', '-i', 'am/numbers.wav', '-af', fx,
                '-ac', '1', '-ar', str(SR), '-b:a', '96k', sys.argv[1]], check=True)
json.dump(spans, open(sys.argv[2], 'w'))
print('longest number', max(s[1] for key, s in spans.items() if key.isdigit()), 'total', round(at, 1))
