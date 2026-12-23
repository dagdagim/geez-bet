"""Makes the engine sound of a motorbike race and of a car race, from tones and noise.  python engines.py <out folder>
Each is one recording of the whole start, from six seconds before the lights go out: revving on the grid, the launch,
the gear changes and the lift off after the line. The race plays it from that moment, so it always matches the picture.
Motorbikes are four-cylinder engines that scream up to 14,000 rpm; cars are V8s, deeper, up to 8,500 rpm."""
import sys, os, subprocess, numpy as np, imageio_ffmpeg
from scipy.signal import butter, sosfilt
FF = imageio_ffmpeg.get_ffmpeg_exe(); OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
SR = 44100; LEAD = 6.0; LENGTH = 30.0; N = int(LENGTH * SR); T = np.arange(N) / SR - LEAD   # t is race time: 0 is the off

def band(x, lo, hi, order=2): return sosfilt(butter(order, [lo, hi], 'bandpass', fs=SR, output='sos'), x)
def low(x, f): return sosfilt(butter(2, f, 'lowpass', fs=SR, output='sos'), x)
def smooth_steps(points):
    """rpm through the race, from (time, rpm) points joined by straight lines."""
    t, r = zip(*points); return np.interp(T, t, r)

def rpm_curve(rng, idle, launch, top, shift_drop, gears, finish):
    """Idle with blips, held high under the lights, then up through the gears and off after the line."""
    pts = [(-LEAD, idle)]
    for k, at in enumerate(np.sort(rng.uniform(-5.8, -3.6, 3))):           # blips of the throttle on the grid
        pts += [(at, idle), (at + .12, idle + (launch - idle) * rng.uniform(.5, .9)), (at + .45, idle)]
    pts += [(-2.6 + rng.uniform(-.2, .2), idle), (-1.9, launch), (-.05, launch * rng.uniform(.97, 1.02))]
    t = rng.uniform(.0, .06); r = launch * .82                               # the clutch bites and pulls the revs down
    pts += [(t + .08, r)]
    for g, span in enumerate(gears):
        t += span * rng.uniform(.94, 1.06); pts += [(t, top * rng.uniform(.97, 1.0))]
        if g < len(gears) - 1: t += .07; pts += [(t, top - shift_drop * (1 - g * .08))]
    while t < finish:                                                        # top gear, flat out, a little up and down
        t += rng.uniform(.6, 1.2); pts += [(t, top * rng.uniform(.95, .99))]
    pts += [(finish + rng.uniform(.3, 1.), top * .97), (finish + 2.2, top * .62), (finish + 5, idle * 1.6), (LENGTH, idle * 1.4)]
    return smooth_steps(pts)

def engine(rng, rpm, cylinders, harmonics, rumble, bright):
    """Firing pulses at rpm/60 * cylinders/2 a second, as a sum of harmonics with an uneven beat, plus combustion noise."""
    f = rpm / 60 * cylinders / 2
    phase = 2 * np.pi * np.cumsum(f) / SR
    wobble = 1 + .04 * low(rng.normal(0, 1, N), 9) * 20                       # no two firings quite alike
    x = np.zeros(N)
    for k in range(1, harmonics + 1):
        x += np.sin(k * phase + rng.uniform(0, 6.3)) * (1 / k ** bright) * (1.25 if k % 2 else 1.)
    if rumble: x += rumble * np.sin(phase / 2 + 1.1) + rumble * .6 * np.sin(phase * 1.5 + .4)   # a V8's burble
    load = np.clip((rpm - rpm.min()) / (rpm.max() - rpm.min()), 0, 1)
    x = x * wobble * (.55 + .6 * load)
    hiss = band(rng.normal(0, 1, N), 900, 6000) * (.5 + .5 * np.sin(phase)) * .18 * (.4 + load)
    x = np.tanh((x + hiss) * 1.6)                                           # the exhaust drives the sound hard
    return x

def race(kind):
    rng = np.random.default_rng(11 if kind == 'motorbikes' else 23)
    out = np.zeros((N, 2))
    finish = 18.6
    for n in range(6):
        if kind == 'motorbikes':
            rpm = rpm_curve(rng, rng.uniform(3200, 3800), rng.uniform(9000, 10500), rng.uniform(13600, 14400), 2600,
                            [.75, 1.05, 1.45, 1.9, 2.5, 3.1], finish)
            x = engine(rng, rpm, 4, 14, 0, .75)
            x = band(x, 90, 9000) + .5 * band(x, 1400, 4200)                 # the airbox howl
        else:
            rpm = rpm_curve(rng, rng.uniform(1300, 1600), rng.uniform(5800, 6600), rng.uniform(8200, 8600), 1500,
                            [.95, 1.35, 1.8, 2.4, 3.0, 3.7], finish)
            x = engine(rng, rpm, 8, 12, .55, .9)
            x = band(x, 45, 7000) + .45 * low(x, 260)                       # weight in the low end
        pan = .5 + (n - 2.5) * .12
        delay = int(rng.uniform(0, .015) * SR)
        x = np.roll(x, delay) * rng.uniform(.8, 1.1)
        out[:, 0] += x * (1 - pan); out[:, 1] += x * pan
    speed = np.clip(T / 6, 0, 1) * (T < finish + 1) + np.clip(1 - (T - finish - 1) / 4, 0, 1) * (T >= finish + 1)
    road = band(rng.normal(0, 1, (N, 2)).T, 120, 2400).T * .5 * speed[:, None]  # tyres and air at speed
    out += road
    fade = np.clip((LENGTH - .3 - (T + LEAD)) / 2.5, 0, 1) * np.clip((T + LEAD) / .4, 0, 1)
    out *= fade[:, None]
    out *= .13 / np.sqrt(np.mean(out[int(LEAD * SR):int((LEAD + 10) * SR)] ** 2))
    out = np.tanh(out * 1.1) / 1.1
    subprocess.run([FF, '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-b:a', '112k',
                    f'{OUT}/engines-{kind}.mp3'], input=out.astype(np.float32).tobytes(), check=True)
    print(kind, 'peak', round(float(np.abs(out).max()), 2))

for kind in ('motorbikes', 'cars'): race(kind)
