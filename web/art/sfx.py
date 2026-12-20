"""Crowd loops from recordings; paws, hooves, gate, bell and hare made from noise and tones.  python sfx.py <out folder>"""
import sys, subprocess, os, numpy as np, imageio_ffmpeg
from scipy.signal import butter, sosfilt, sosfiltfilt
FF = imageio_ffmpeg.get_ffmpeg_exe(); OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True); SR = 44100; rng = np.random.default_rng(3)
def read(p, ss, t): return np.frombuffer(subprocess.run([FF, '-loglevel', 'error', '-ss', str(ss), '-t', str(t), '-i', p, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout, np.float32).reshape(-1, 2).astype(np.float64)
def write(n, a, rate, level):
    a = a if a.ndim == 2 else a[:, None]; a = a*level/np.sqrt(np.mean(a**2)); pk = np.abs(a).max(); a = np.tanh(a*1.1)/1.1 if pk > .95 else a
    subprocess.run([FF, '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', str(a.shape[1]), '-i', '-', '-b:a', rate, f'{OUT}/{n}.mp3'], input=a.astype(np.float32).tobytes(), check=True); print(n, round(len(a)/SR, 2), 'peak', round(float(np.abs(a).max()), 2))
def band(x, lo, hi): return sosfilt(butter(2, [lo, hi], 'bandpass', fs=SR, output='sos'), x, axis=0)
def loop(a, fade):
    """Blend the end into the start, then add .25 s either side so the player can loop between marks."""
    f = int(fade*SR); w = np.sqrt(np.linspace(0, 1, f))[:, None]; L = len(a)-f; b = a[:L].copy(); b[:f] = a[:f]*w+a[L:]*w[::-1]; m = int(.25*SR); return np.vstack([b[-m:], b, b[:m]])
write('crowd', loop(read('snd/360703_eguobyte_large_crowd_medium_distance_stereo.wav', 8, 16), 2), '96k', .12)
r = read('snd/Arrowhead_Stadium_crowd_noise.wav', .2, 9.2); r = sosfiltfilt(butter(2, 130, 'highpass', fs=SR, output='sos'), r, axis=0)
write('roar', loop(r, 2), '96k', .16)
# paws on sand: each stride is four quick thuds; six dogs out of step, 3 s that repeats
n = int(2.96*SR); g = np.zeros((n, 2)); T = 2.96/8
for dog in range(6):
    pan = .5+(rng.random()-.5)*.5; off = rng.random()*T
    for s in range(8):
        for beat, amp in ((0, 1), (.055, .8), (.17, .9), (.215, .75)):
            t = np.arange(int(.10*SR))/SR; nz = rng.normal(0, 1, len(t)); thud = band(nz, 60, 260)*np.exp(-t*55)*3.2+band(nz, 700, 2600)*np.exp(-t*95)*.5
            i = (int((s*T+off+beat+rng.normal(0, .004))*SR)+np.arange(len(t))) % n; a = thud*amp*(.6+.5*rng.random()); g[i, 0] += a*(1-pan); g[i, 1] += a*pan
m = int(.25*SR); write('paws', np.vstack([g[-m:], g, g[:m]]), '80k', .10)
# hooves on turf: three beats and a silence to each stride, deeper than paws; eight horses out of step, 3.52 s that repeats
n = int(3.52*SR); g = np.zeros((n, 2)); T = 3.52/8
for horse in range(8):
    pan = .5+(rng.random()-.5)*.6; off = rng.random()*T; weight = .8+.4*rng.random()
    for s in range(8):
        for beat, amp in ((0, .85), (.095, 1.), (.115, .6), (.205, .95)):
            t = np.arange(int(.20*SR))/SR; nz = rng.normal(0, 1, len(t)); f = 62+16*rng.random()
            thud = np.sin(2*np.pi*(f*t+30*(1-np.exp(-t*40))/40))*np.exp(-t*26)*1.1+band(nz, 45, 170)*np.exp(-t*30)*3.4+band(nz, 250, 1100)*np.exp(-t*70)*.8
            i = (int((s*T+off+beat+rng.normal(0, .006))*SR)+np.arange(len(t))) % n; a = thud*amp*weight*(.7+.4*rng.random()); g[i, 0] += a*(1-pan); g[i, 1] += a*pan
m = int(.25*SR); write('hooves', np.vstack([g[-m:], g, g[:m]]), '80k', .12)
# bell: an electric starting bell, struck 22 times a second
t = np.arange(int(1.7*SR))/SR; b = np.zeros(len(t))
for hit in np.arange(0, .95, 1/22):
    u = np.clip(t-hit, 0, None); on = t >= hit
    for f, d, a in ((1180, 5, 1.), (1193, 5, .7), (2710, 8, .6), (3890, 12, .35), (5230, 18, .2)): b += on*a*np.sin(2*np.pi*f*u)*np.exp(-u*d)*(.85+.3*rng.random())
write('bell', b*np.clip((1.7-t)/.4, 0, 1), '64k', .08)
# gate: spring release, the frame slamming up, then rattling
t = np.arange(int(1.1*SR))/SR; c = np.zeros(len(t))
for at, amp in ((0, .7), (.13, 1.), (.21, .35), (.28, .2)):
    u = np.clip(t-at, 0, None); on = t >= at
    for f, d, a in ((187, 9, .6), (312, 11, .5), (547, 14, .45), (911, 17, .4), (1430, 22, .3), (2210, 28, .22), (3370, 36, .15)): c += on*amp*a*np.sin(2*np.pi*f*(1+rng.normal(0, .01))*u)*np.exp(-u*d)
    c += on*amp*1.3*band(rng.normal(0, 1, len(t)), 300, 5000)*np.exp(-u*45)
d = int(.085*SR); c[d:] += c[:-d]*.22; write('gate', c, '64k', .13)
# hare: motor whine and wheels on the rail, arriving and going away
t = np.arange(int(5.2*SR))/SR; near = 1/(1+((t-2.9)/.75)**2); pitch = 1.06-.12/(1+np.exp(-(t-2.9)*5)); ph = 2*np.pi*np.cumsum(210*pitch*(1+.01*np.sin(2*np.pi*7*t)))/SR
h = sum(np.sin(ph*k)*a for k, a in ((1, .4), (2, .5), (3, .3), (5, .16), (8, .08)))*.5+band(rng.normal(0, 1, len(t)), 900, 4200)*(1+.7*np.sign(np.sin(ph/9)))*.9
h *= near*np.clip(t/.4, 0, 1)*np.clip((5.2-t)/.5, 0, 1); p = 1/(1+np.exp(-(t-2.9)*2.2)); write('hare', np.stack([h*np.sqrt(1-p*.8), h*np.sqrt(.2+p*.8)], 1), '64k', .07)
