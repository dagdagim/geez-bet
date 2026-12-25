# GreyHouse

Greyhound races, horse races, motorbike and car races, Keno, a Spin wheel and Bingo for betting places. A dog race runs every 4½ minutes, with 4 minutes of
betting, and a horse, motorbike or car race about every 2 minutes, unless an admin changes the timing, and there is a Keno draw and a spin every 3 minutes and a Bingo draw every 4. The races are made up by the site:
nobody bets on a real race.

- **Admin** (`/admin`) controls everything: races, timing, odds, dogs, accounts, balances, bets, settings, and a log of
  every change.
- **Players** run a place of their own. They take cash from customers and sell them printed tickets. The stake
  comes out of the player's balance and winnings go into it when the race ends. Scanning a ticket says whether it won,
  and the player hands over the cash.
- **Anyone else** who opens the site gets the odds and the races, for a TV on the wall.

Dog races are at `/`, horse races at `/horses`, motorbike races at `/motorbikes`, car races at `/cars`, Keno at `/keno`,
Spin at `/spin` and Bingo at `/bingo`. Small cards at the bottom of each game lead to the
others.

The bets on a race are the usual ones at a real track. Six dogs run in a dog race, and six horses in a horse race (races before the change had eight).
Six riders race superbikes in a motorbike race, and six drivers race GT cars in a car race, from a standing start under
five red lights. There are fifteen bikes and fifteen cars, and each race draws its six again, so the line-up changes every
time; each keeps its own number, which the race card, tickets and results show (races before the change had 1 to 6).

| Bet | Runners | Wins when | Dogs | Horses, motorbikes, cars |
| --- | --- | --- | --- | --- |
| Win | 1 | It finishes first. | Yes | Yes |
| Place | 1 | It finishes first or second. | Yes | Yes |
| Show | 1 | It finishes first, second or third. | | Yes |
| Quinella | 2 | They finish first and second, in any order. | Yes | Yes |
| Exacta | 2 | They finish first and second, in the order picked. | Yes | Yes |
| Trifecta | 3 | They finish first, second and third, in the order picked. | | Yes |

A trifecta can pay up to 500 times the stake.

**Keno** (`/keno`): the customer picks 1 to 10 numbers from 80, and 20 are drawn. What they win depends on how many of
theirs come up, and is printed on the ticket. Tickets, scanning, balances and figures are the same as for races. On the
admin Keno page an admin sets the house's share and the largest stake, and can make a draw void. A voice calls each
number as it is drawn.

**Spin** (`/spin`): a wheel with the numbers 0 to 36, red, black and a green zero. A bet on one number pays 36 times the
stake; red or black, odd or even pay 2 times, and a dozen (1 to 12, 13 to 24, 25 to 36) pays 3 times. Zero loses every bet
but a bet on zero. Betting is open for 2½ minutes, then the ball is spun. On the admin Spin page an admin sets the
largest stake, switches betting off, and can make a spin void.

**Bingo** (`/bingo`): 35 balls are drawn from 75 (B 1 to 15, I, N, G, then O 61 to 75). A ticket holds up to 8 numbered
cards, 1 to 1000; card 57 is the same card everywhere, so a customer can ask for theirs. A card pays by how many lines it
completes with the balls: rows, columns and the two diagonals, with the free middle square counting as drawn. With the
house's share at 15%, one line pays 2 times the stake, two 5.4, three 20 and four or more 105. About 1 card in 4 wins.
Betting is open for nearly 3 minutes, then the balls are called “B 12” and so on, in Amharic. On the admin Bingo page an
admin sets the house's share and the largest stake, switches betting off, and can make a draw void. The results page
checks any card against any finished draw.

**Asking for a game**: every place can sell dog races. Horse, motorbike and car races, Keno, Spin and Bingo each need the admin's
approval. A place asks on that game's page, and the admin approves or refuses on the admin Requests page, on the place's
account page, or in the Telegram group. An admin can stop a game for a place later; tickets it has sold are still paid.

When betting closes the race or draw fills the screen, and then it is back to the odds.

Needs Node.js 24 or newer and a PostgreSQL database. Write its address in a file called `.env.local` here. Spaces and
signs in a name or password are written as in a web address, such as `%20` for a space. The tables are made by themselves.

```
DATABASE_URL=postgres://postgres:password@localhost:5432/greyhouse
```

```
npm install
npm run dev        # http://localhost:3000
npm test           # odds, draw, payouts, accounts, admin, tickets, payments
npm run admin -- <username>   # makes an admin, see below
npm run build && npm start
```

## Accounts

`npm run admin -- <username>` makes that account an admin. If there is no such account it is created, and its password
is shown once. Add `--new-password` if an admin has forgotten theirs. Admins can't sell tickets.

Admins add players on the Accounts page, and can give or take credits there. New accounts start with nothing, unless
Settings says otherwise. Anyone can also join by themselves, until that is switched off there.

With `SMSHUB_KEY` set, joining takes a phone number and a code sent to it by SMS. Signing in later takes only the
username and password. **SMS Hub's rules forbid betting sites, codes included, and they switch off accounts for it.** Set
the key only once they have agreed in writing, or change `lib/sms.ts` to a company that does.

Taking cash bets needs a gambling licence in most countries.

In live operation nobody can pick a winner or see one early, admins included. The draw is fixed before betting opens and
its fingerprint is shown to players, so the result can be checked afterwards.

## Test mode

Test mode is off by default. On Vercel, admins get an isolated Test sandbox backed by the `geez_test` PostgreSQL schema;
the database role must be allowed to create that schema. All test tickets, balances, results, automatic picks and logs
stay in that schema. Normal shop pages, tickets, settlements and results continue to use the ordinary schema. The
sandbox uses a synthetic shop with credits that have no cash value. Only admins can open or use it; players and cashiers
cannot see it.

On a local copy, the sandbox page is available only when started with `GEEZ_TEST_MODE=1` and a database on the same
computer. This keeps a local test copy from accidentally using a remote database.

The Test sandbox page can create test tickets for every game while the switch is on. An event's first ticket marks it as
a test event only if that ticket is sold while test mode is on and no earlier ticket exists. After betting closes, the
system automatically chooses the outcome with the least money staked on it; outcomes with no bets count as zero, and ties
are chosen at random. Race stakes count toward each runner named in the bet; Spin stakes count toward each covered pocket,
and Keno/Bingo stakes count toward each selected number or card square. Every result and switch change is logged in the
sandbox. Turning the switch off stops new test events and prevents further ticket sales on pending test events until it
is on again.

## Buying credits

1. An admin enters the Telebirr number and CBE account on the Settings page. Until then players can't send payments.
2. The player sends the money, opens "Add money", and gives the amount with the transaction ID, a screenshot, or both.
3. It shows up on the admin Payments page. The admin finds the money in their own Telebirr or CBE account, then accepts
   it, and the credits are added at once. Or they refuse it with a reason, which the player sees.

One birr buys 2 credits: `CREDITS_PER_BIRR` in `lib/deposits.ts`. On tickets a credit is one birr of cash, so
the difference is what a player earns. Credits can't be turned back into money.

### In a Telegram group

Payments and requests for horse races or Keno can also be decided in a Telegram group. This needs the site to be online, as Telegram has to reach it.

1. Send `/newbot` to [@BotFather](https://t.me/BotFather) and paste the token it gives you on the Settings page.
2. Make a group, press "Pick the group in Telegram" on the Settings page, and pick it.
3. Every other admin who should decide opens Settings and presses "Connect my Telegram".

Each payment shows up there with its screenshot and buttons. Accepting takes two taps. For a screenshot without a
transaction ID the bot asks for it, and the admin replies to that message. Others in the group can read but not decide.
The bot's token is kept in the database.

Each transaction ID gives credits once. The site does not talk to Telebirr or CBE, so looking for the money is up to
the admin: screenshots can be faked.

## Ticket printer and scanner

- **Printer**: any receipt printer with a Windows driver. Make it the default printer, set its paper to 80 or 58 mm,
  and choose the same width above the list of tickets. Each computer remembers its own.
- **Printing without a dialog**: close Chrome, then start it with `chrome.exe --kiosk-printing http://localhost:3000`.
  Every ticket then goes straight to the default printer.
- **Scanner**: any USB scanner that types like a keyboard, with Code 128 on and "Enter" after each scan. Most come set
  this way. A scan is picked up anywhere on the race page, even while a race is running.

- **A phone instead of a scanner**: sign in on the phone with the account that sold the ticket, and open Scan. The
  camera reads the barcode live and shows whether the ticket has won. Browsers only allow live video over HTTPS; without
  it the page reads a photo instead. To try it, put the phone on the same Wi-Fi, run `npm run phone` in place of
  `npm run dev`, and open the `https` address it prints. The phone warns once about the certificate, as this computer
  made it itself.

A ticket's number is random. It can be paid only once, and only by the player who sold it, so a copy is worth nothing.

## Environment

| Variable | Default | Use |
| --- | --- | --- |
| `DATABASE_URL` | None | The PostgreSQL database, with accounts, bets, screenshots and the race secret. |
| `TIME_ZONE` | The server's own | Time zone for tickets, daily totals and the admin pages, such as `Africa/Addis_Ababa`. |
| `SMSHUB_KEY` | None | Key for SMS codes when joining. Without it, joining takes no phone number. See Accounts. |
| `CAMERA_PORT` | `3443` | Port of the HTTPS address that `npm run phone` opens. |
| `RACE_SECRET` | Made on first run | Decides every race. Anyone who has it can work out future results. |
| `GEEZ_TEST_MODE` | None | Set to `1` only on a local test copy to make the Test sandbox page available. |

Use HTTPS in production: the sign-in cookie is not sent without it. Back up the database: the balances are in there.

`npm run import -- data/greyhouse.db` moves everything from the file that versions before PostgreSQL used.

## Putting it on Vercel

1. On Vercel, add this repository as a new project and set **Root Directory** to `web`.
2. Under Storage, create a Neon PostgreSQL database in Frankfurt and connect it to the project. That sets `DATABASE_URL`.
   `vercel.json` runs the site in Frankfurt too. Keep the two together, as every page asks the database several times.
3. Under Settings, Environment Variables, set `TIME_ZONE` to `Africa/Addis_Ababa`. Vercel runs on UTC.
4. Deploy. Then make the first admin from your own computer, with the new database's address for this one command:
   `DATABASE_URL="postgres://…" npm run admin -- <username>`

Vercel's free plan is for personal, non-commercial sites only.

## Where things are

- `lib/db.ts`: the PostgreSQL connection and its tables
- `lib/sports.ts`: what differs between dog, horse, motorbike and car races
- `lib/racing.ts`, `lib/payout.ts`: odds, draw and bet rules
- `lib/schedule.ts`: which race is on, and the rules it runs by
- `lib/keno-rules.ts`, `lib/keno.ts`: when Keno draws are, what they pay, and their numbers
- `lib/spin-rules.ts`, `lib/spin.ts`: when spins are, what they pay, and their numbers
- `lib/spin-view.ts`, `lib/spin-sound.ts`: the wheel and ball, and their sound
- `lib/bingo-rules.ts`, `lib/bingo.ts`, `lib/bingo-sound.ts`: Bingo's cards, lines, exact odds, draws and caller
- `lib/games.ts`, `lib/game-access.ts`: which places may sell horse, motorbike and car races, Keno, Spin and Bingo
- `lib/betting.ts`: checking bets, payouts and refunds
- `lib/house.ts`: stake limits and the other settings
- `lib/read-barcode.ts`: reading a barcode with a phone's camera, using [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT)
- `scripts/phone.ts`, `lib/certificate.ts`: the site over HTTPS for a phone on the same Wi-Fi
- `lib/tickets.ts`, `lib/barcode.ts`: selling, checking and paying tickets
- `lib/deposits.ts`: payments that players send, for an admin to check
- `lib/telegram.ts`, `app/telegram`: payments and requests in a Telegram group
- `lib/sign-up.ts`, `lib/sms.ts`: joining with a code sent by SMS
- `lib/admin.ts`: everything the admin pages read and change
- `lib/dogs.ts`, `lib/horses.ts`, `lib/riders.ts`, `lib/drivers.ts`: the dogs, horses, riders and drivers a new database starts with
- `lib/race-plan.ts`: where each runner is at every moment
- `lib/race-view.ts`, `lib/race-ground.ts`: draw the race, camera and zoom, from the images in `public/race`
- `lib/commentary.ts`: what the commentator says and when
- `lib/race-sound.ts`: crowd, hare or bell, gates, feet or engines, and commentator
- `lib/keno-sound.ts`: the voice that calls the Keno numbers
- `lib/sound.ts`: what both of those share
- `art/`: the scripts that made the pictures and recordings

## The commentator and new runners

Add and rename dogs and horses on the admin Dogs and Horses pages. The commentator has recorded lines for the 36 names in `lib/dogs.ts`, and
calls any other dog by its trap: "Trap Four hits the front!" Horses work the same way, with the 40 names in
`lib/horses.ts` and "Number Four" for others, and so do riders and drivers, with the names in `lib/riders.ts` and
`lib/drivers.ts`. To record another name, add it to that file and run this.
In Python 3.10 to 3.13:

```
pip install kokoro-onnx soundfile imageio-ffmpeg
# put kokoro-v1.0.onnx and voices-v1.0.bin in art/kmodel, from
# https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
cd art
python voice.py dogs ../lib/dogs.ts ../public/race/voice ../lib/commentary-clips.json
python voice.py horses ../lib/horses.ts ../public/race/voice ../lib/commentary-horses.json
python voice.py motorbikes ../lib/riders.ts ../public/race/voice ../lib/commentary-motorbikes.json
python voice.py cars ../lib/drivers.ts ../public/race/voice ../lib/commentary-cars.json
python keno_voice.py ../public/keno/numbers.mp3 ../lib/keno-clips.json   # the Keno numbers in English
python keno_voice_am.py ../public/keno/numbers-am.mp3 ../lib/keno-clips-am.json   # and in Amharic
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
- `horse-1` to `horse-8` and `horse-shadow` are made from Eadweard Muybridge's photographs of a galloping horse
  (Animal Locomotion, plate 626, 1887), which are in the public domain. Coats, jockeys' silks, saddle cloths and tack
  were added for this site. In `art/`, run `horse_cut.py`, `horse_level.py` and `horse_coats.py <folder>`, then
  `horse_real.py <folder> <frames>` and `horse_sheet.py <frames> <folder> <out>`. The last two give each frame photo
  detail with Stable Diffusion 1.5 ([Realistic Vision 5.1](https://huggingface.co/SG161222/Realistic_Vision_V5.1_noVAE),
  CreativeML OpenRAIL-M), held to its shape by ControlNet tile; see the top of `horse_real.py`.
- The hooves and the starting bell were made for this site.
- The motorbikes, cars and riders were modelled and rendered for this site in Blender, then given photo detail with
  Stable Diffusion 1.5 (Realistic Vision 5.1, as above) held to their shape by ControlNet tile. In `art/`, run
  `vehicles.py car` and `vehicles.py bike`, then `vehicles_real.py car <models> <out>` and `vehicles_real.py bike <models> <out>`.
  The car is a GT race car, and its pass is free enough to read as a photograph; its number and its sponsor box are
  copied back from the render, where their writing is exact. A bike's pass is freer still, so its rider looks like a real
  person; `bike_cut.py <BiRefNet lite .onnx> <out>` then cuts each bike out with the BiRefNet lite model (MIT) and writes
  the race pictures. `engines.py <out>` makes the engine sounds from tones
  and noise; `asphalt` is from Poly Haven (CC0). The circuit wall is `scene.py wall motor` and `post.py <out> motor`.
- The stadium, traps, starting gate, rail and winning post were modelled and rendered for this site in Blender. `sand`, `grass` and
  the concrete and metal surfaces are from [Poly Haven](https://polyhaven.com) (CC0).
- The Spin wheel was modelled and rendered for this site in Blender: in `art/`, run `wheel.py both`. It renders
  `render/wheel-bowl.png` and `wheel-rotor.png`, kept as WebP in `public/spin`; the rotor turns on top of the bowl in the browser. The sound of
  the ball is made in the browser, and the Keno caller's voice calls the number.
- The Bingo caller is the Amharic Keno caller: her numbers, with the letters and the opening and closing lines recorded
  in the same voice by `art/bingo_voice_am.py`, kept in `public/bingo`.
- The commentator and the English Keno caller are a synthetic voice, [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0).
- The Amharic Keno caller is a synthetic voice too: OmniVoice Amharic (Apache 2.0) with the Higgs Audio v2 tokenizer.
  Built with Higgs Materials licensed from Boson AI USA, Inc., Copyright Boson AI USA, Inc., All Rights Reserved and Meta Llama 3 licensed under the Meta Llama 3 Community License, Copyright Meta Platforms, Inc., All Rights Reserved. Keep this credit in the site footer.
