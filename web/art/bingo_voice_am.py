"""Records the Amharic Bingo caller's letters: python bingo_voice_am.py <letters-am.mp3> <bingo-clips-am.json>

The same voice as the Keno caller (see keno_voice_am.py): am/voice.wav saying VOICE_SAYS, with OmniVoice Amharic in
omni/am. The numbers come from the Keno recording; this one holds the letters B I N G O, the opening line and the closing
line. Lines are kept in am/bingo-lines/, so it carries on where it stopped. A letter is kept short, as the number follows it."""
import sys, os, json, subprocess, numpy as np, soundfile as sf

SR, LETTER = 24000, .5
VOICE_SAYS = 'ሰላም፣ እንኳን ወደ ኬኖ በደህና መጣችሁ። አሁን ቁጥሮቹ ይወጣሉ። አንድ፣ ሁለት፣ ሦስት፣ አራት፣ አምስት።'
LINES = {
    'start': 'ቢንጎ ሊጀመር ነው።', 'end': 'ሠላሳ አምስቱም ኳሶች ወጥተዋል።',
    'B': 'ቢ።', 'I': 'አይ።', 'N': 'ኤን።', 'G': 'ጂ።', 'O': 'ኦ።',
}


def spoken(a):
    a = np.asarray(a, np.float64).squeeze(); return np.abs(a).max() / max(np.sqrt(np.mean(a ** 2)), 1e-9) > 5


missing = [key for key in LINES if not os.path.exists(f'am/bingo-lines/{key}.wav')]
if missing:
    import torch
    from omnivoice import OmniVoice, OmniVoiceGenerationConfig as Config
    os.makedirs('am/bingo-lines', exist_ok=True)
    model = OmniVoice.from_pretrained('omni/am', device_map='cpu', dtype=torch.float32)
    voice = model.create_voice_clone_prompt('am/voice.wav', VOICE_SAYS)
    for key in missing:
        for seed in range(1, 9):                       # another seed only when a line comes out as a hum
            torch.manual_seed(seed)
            a = model.generate(text=LINES[key], language='Amharic', voice_clone_prompt=voice,
                               generation_config=Config(num_step=32, guidance_scale=2., pad_duration=0., fade_duration=.02))[0]
            if spoken(a): break
        sf.write(f'am/bingo-lines/{key}.wav', np.asarray(a).squeeze(), SR)
        print(key, 'seed', seed, 'seconds', round(np.asarray(a).size / SR, 2), flush=True)

import imageio_ffmpeg
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()


def quicker(a, by):
    """The same line, `by` times quicker, at the same pitch (ffmpeg's atempo)."""
    sf.write('am/slow.wav', a.astype(np.float32), SR)
    subprocess.run([FFMPEG, '-y', '-loglevel', 'error', '-i', 'am/slow.wav', '-af', f'atempo={by:.4f}', 'am/quick.wav'], check=True)
    return sf.read('am/quick.wav')[0]


def tidy(key):
    a = sf.read(f'am/bingo-lines/{key}.wav')[0]; a = a / np.abs(a).max()
    loud = np.nonzero(np.abs(a) > .02)[0]
    a = a[max(0, loud[0] - 240):loud[-1] + 600]
    a[-400:] *= np.linspace(1, 0, 400)
    return a / np.sqrt(np.mean(a[np.abs(a) > .05] ** 2)) * .16


at, parts, spans, gap = 0., [], {}, np.zeros(int(.25 * SR))
for key in LINES:
    a = tidy(key)
    if len(key) == 1 and len(a) / SR > LETTER: a = quicker(a, len(a) / SR / LETTER)
    spans[key] = [round(at, 3), round(len(a) / SR, 3)]
    parts += [a, gap]; at += (len(a) + len(gap)) / SR
sf.write('am/bingo.wav', np.concatenate(parts).astype(np.float32), SR)
# The same clean-up as the Keno caller, so that letter and number sound as one voice.
fx = ('highpass=f=80,afftdn=nf=-32,equalizer=f=220:t=q:w=1:g=1.5,equalizer=f=3200:t=q:w=1.2:g=2.5,'
      'acompressor=threshold=-20dB:ratio=3:attack=5:release=90:makeup=2,aecho=0.8:0.6:38:0.1,alimiter=limit=.9')
subprocess.run([FFMPEG, '-y', '-loglevel', 'error', '-i', 'am/bingo.wav', '-af', fx,
                '-ac', '1', '-ar', str(SR), '-b:a', '96k', sys.argv[1]], check=True)
json.dump(spans, open(sys.argv[2], 'w'))
print('letters', {key: s[1] for key, s in spans.items()})
