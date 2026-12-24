"""Records the race commentator with the Kokoro voice model (Apache 2.0):
python voice.py <dogs|horses|motorbikes|cars> <names.ts> <audio folder> <clips.json>"""
import sys, re, json, os, subprocess, numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
import imageio_ffmpeg
FF = imageio_ffmpeg.get_ffmpeg_exe()
SPORT = sys.argv[1]; HORSES = SPORT != 'dogs'   # every race but a dog race calls its runners by number, with the horses' lines
names = re.findall(r"'([^']+)'", open(sys.argv[2]).read()); out = sys.argv[3]; os.makedirs(out, exist_ok=True)
NUMBERS = ('One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen')
names += ['Number ' + n for n in NUMBERS] if HORSES else ['Trap ' + n for n in NUMBERS[:6]]  # for those whose own name is not recorded
k = Kokoro('kmodel/kokoro-v1.0.onnx', 'kmodel/voices-v1.0.bin')
style = k.get_voice_style('bm_george')*.6 + k.get_voice_style('bm_fable')*.4
SR = 24000
# line: words, speaking speed, pitch lift (excitement)
LINES = {
 'break': ("{} is out quickest!", 1.22, 1.03), 'break2': ("{} flies out of the traps!", 1.25, 1.03),
 'lead': ("{} leads!", 1.18, 1.03), 'lead2': ("{} is in front!", 1.22, 1.04), 'lead3': ("{} shows them the way!", 1.25, 1.04),
 'from': ("From {}!", 1.18, 1.03), 'then': ("Then {}.", 1.18, 1.02), 'move': ("{} is making a move!", 1.28, 1.05),
 'front': ("{} hits the front!", 1.28, 1.07), 'last': ("{} has plenty to do!", 1.25, 1.02), 'late': ("It's {}, on the run to the line!", 1.3, 1.09),
 'chase': ("{} is closing!", 1.3, 1.09), 'and': ("And {}!", 1.22, 1.07),
 'win': ("{} wins it!", 1.12, 1.10), 'win2': ("{} gets up on the line!", 1.22, 1.10), 'second': ("{} is second.", 1.12, 1.02), 'third': ("{}, third.", 1.10, 1.0)}
ANY = {
 'intraps': ("The dogs are in the traps.", 1.05, 1.0), 'ready': ("Here comes the hare!", 1.08, 1.02), 'off': ("And they're off!", 1.05, 1.08),
 'close': ("There's nothing between them!", 1.3, 1.08), 'clear': ("Going further clear!", 1.25, 1.06), 'photo': ("It's desperately close!", 1.2, 1.09)}
MOTOR = {'motorbikes': 'bikes', 'cars': 'cars'}.get(SPORT)
if HORSES:
    LINES['break2'] = ("{} is away smartly!", 1.25, 1.03); LINES['lead3'] = ("{} takes them along!", 1.25, 1.04)
    ANY['intraps'] = ("The horses are in the gate.", 1.05, 1.0); ANY['ready'] = ("They're all in, and ready to run.", 1.1, 1.02)
def say(words, speed, lift):
    a, sr = k.create(words, voice=style, speed=speed/lift, lang='en-gb'); a = a/np.abs(a).max()
    loud = np.nonzero(np.abs(a) > .02)[0]; a = a[max(0, loud[0]-240):loud[-1]+900]
    n = int(len(a)/lift); a = np.interp(np.arange(n)*lift, np.arange(len(a)), a)          # higher and quicker, as an excited voice is
    a[-600:] *= np.linspace(1, 0, 600); return a/np.sqrt(np.mean(a[np.abs(a) > .05]**2))*.16
def pack(lines, name, path):
    at, parts, spans = 0., [], {}
    for key, (words, sp, lift) in lines.items():
        a = say(words.format(name), sp, lift); spans[key] = [round(at, 3), round(len(a)/SR, 3)]; gap = np.zeros(int(.25*SR)); parts += [a, gap]; at += (len(a)+len(gap))/SR
    sf.write('tmp.wav', np.concatenate(parts).astype(np.float32), SR)
    fx = 'highpass=f=150,acompressor=threshold=-22dB:ratio=5:attack=3:release=70:makeup=3,equalizer=f=2600:t=q:w=1.1:g=4,equalizer=f=350:t=q:w=1:g=-2,alimiter=limit=.9'
    subprocess.run([FF, '-y', '-loglevel', 'error', '-i', 'tmp.wav', '-af', fx, '-ac', '1', '-ar', '24000', '-b:a', '40k', path], check=True); return spans
if MOTOR:
    ANY['intraps'] = (f"The {MOTOR} are on the grid.", 1.05, 1.0); ANY['ready'] = ("The lights are coming on.", 1.08, 1.02)
    ANY['off'] = ("And away they go!", 1.08, 1.08)
clips = {'words': {k: v[0] for k, v in {**ANY, **LINES}.items()}, 'any': pack(ANY, '', f"{out}/{'any' if SPORT == 'dogs' else 'any-' + SPORT}.mp3"), 'names': {}}
os.makedirs('spans', exist_ok=True)
for n in names:                                        # carries on where it stopped
    p = f'spans/{n}.json'
    if not os.path.exists(p): s_ = pack(LINES, n, f"{out}/{n.lower().replace(' ', '-')}.mp3"); json.dump(s_, open(p, 'w')); print(n, flush=True)
    clips['names'][n] = json.load(open(p))
json.dump(clips, open(sys.argv[4], 'w'))
