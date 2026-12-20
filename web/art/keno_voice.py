"""Records the Keno caller with the Kokoro voice model (Apache 2.0): python keno_voice.py <keno.mp3> <clips.json>

Run it from the folder that holds kmodel/. One file holds every line; the json says where each one starts and how
long it is. Balls come 1.1 seconds apart, so no number may take longer than MOST."""
import sys, os, json, subprocess, numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
import imageio_ffmpeg

SR = 24000
MOST = 0.98
ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = 'twenty thirty forty fifty sixty seventy eighty'.split()

k = Kokoro('kmodel/kokoro-v1.0.onnx', 'kmodel/voices-v1.0.bin')
style = k.get_voice_style('bm_george') * .6 + k.get_voice_style('bm_fable') * .4


def words(n):
    if n == 8: return 'number eight'  # alone, this voice makes it sound like "late"
    if n < 20: return ONES[n]
    return TENS[n // 10 - 2] + ('-' + ONES[n % 10] if n % 10 else '')


def say(text, speed):
    a, _ = k.create(text, voice=style, speed=speed, lang='en-gb')
    a = a / np.abs(a).max()
    loud = np.nonzero(np.abs(a) > .02)[0]
    a = a[max(0, loud[0] - 240):loud[-1] + 900]
    a[-600:] *= np.linspace(1, 0, 600)
    return a / np.sqrt(np.mean(a[np.abs(a) > .05] ** 2)) * .16


def number(n):
    speed = 1.0 if n <= 20 or n % 10 == 0 else 1.2
    while True:  # quicker until it fits between two balls
        a = say(words(n).capitalize() + '.', speed)
        if len(a) / SR <= MOST: return a
        speed *= max(1.04, len(a) / SR / MOST * 1.02)


def kept(key, make):  # carries on where it stopped
    path = f'keno-lines/{key}.npy'
    if not os.path.exists(path): np.save(path, make()); print(key, flush=True)
    return np.load(path)


os.makedirs('keno-lines', exist_ok=True)
lines = {'start': kept('start', lambda: say('Here come the numbers.', 1.05)), 'end': kept('end', lambda: say('And that is all twenty numbers.', 1.05))}
lines |= {str(n): kept(n, lambda: number(n)) for n in range(1, 81)}
at, parts, spans = 0., [], {}
gap = np.zeros(int(.25 * SR))
for key, a in lines.items():
    spans[key] = [round(at, 3), round(len(a) / SR, 3)]
    parts += [a, gap]
    at += (len(a) + len(gap)) / SR
sf.write('keno.wav', np.concatenate(parts).astype(np.float32), SR)
fx = 'highpass=f=120,acompressor=threshold=-22dB:ratio=4:attack=3:release=70:makeup=3,equalizer=f=2600:t=q:w=1.1:g=3,alimiter=limit=.9'
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-y', '-loglevel', 'error', '-i', 'keno.wav', '-af', fx,
                '-ac', '1', '-ar', '24000', '-b:a', '48k', sys.argv[1]], check=True)
json.dump(spans, open(sys.argv[2], 'w'))
print('longest number', max(s[1] for key, s in spans.items() if key.isdigit()), 'total', round(at, 1))
