# GreyHouse

Greyhound race betting with play credits. A new race runs every 90 seconds.

Needs Node.js 24 or newer.

```
npm install
npm run dev        # http://localhost:3000
npm test           # odds, draw, payouts, accounts
npm run build && npm start
```

## Settings

| Variable | Default | Use |
| --- | --- | --- |
| `DATABASE_FILE` | `data/greyhouse.db` | Where accounts, bets and the race secret are stored. |
| `RACE_SECRET` | Made on first run | Decides every race. Anyone who has it can work out future results. |

Keep the database on a disk that survives restarts and run one server. Hosts that wipe local files on each
deploy need a hosted database instead. Use HTTPS in production: the sign-in cookie is not sent without it.

## Where things are

- `lib/racing.ts`: schedule, odds, draw and bet rules
- `lib/betting.ts`: placing bets, payouts, top-ups and stake limits
- `lib/dogs.ts`: dog names
- `lib/race-plan.ts`: where each dog is at every moment
- `lib/race-view.ts`, `lib/race-ground.ts`: draw the race, camera and zoom, from the images in `public/race`
- `lib/commentary.ts`: what the commentator says and when
- `lib/race-sound.ts`: crowd, hare, traps, paws and commentator
- `art/`: the scripts that made the pictures and recordings

## Changing the dogs' names

Each name has its own recorded lines, so a new name in `lib/dogs.ts` needs recording too, or `npm test` fails.
In Python 3.10 to 3.13:

```
pip install kokoro-onnx soundfile imageio-ffmpeg
# put kokoro-v1.0.onnx and voices-v1.0.bin in art/kmodel, from
# https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
cd art
python voice.py ../lib/dogs.ts ../public/race/voice ../lib/commentary-clips.json
```

## Credits

- `dog-1` to `dog-6` and `shadow` are cut from
  [Slow motion of running greyhound](https://commons.wikimedia.org/wiki/File:Slow_motion_of_running_greyhound.webm)
  by Supreme Chungus, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Edited: background removed,
  parts outside the shot rebuilt, coats recoloured, racing jackets and muzzles added. These edited images carry the
  same licence. Keep the credit in the site footer.
- `sound/roar` is cut from
  [Arrowhead Stadium crowd noise](https://commons.wikimedia.org/wiki/File:Arrowhead_Stadium_crowd_noise.wav) by
  Kj1595, also CC BY-SA 4.0: the same rules apply.
- `sound/crowd` is cut from
  [Large crowd, medium distance](https://commons.wikimedia.org/wiki/File:360703_eguobyte_large-crowd-medium-distance-stereo.wav)
  by eguobyte (CC0). The paws, traps and hare were made for this site.
- The stadium, traps, rail and winning post were modelled and rendered for this site in Blender. `sand`, `grass` and
  the concrete and metal surfaces are from [Poly Haven](https://polyhaven.com) (CC0).
- The commentator is a synthetic voice, [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0).
