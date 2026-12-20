# GreyHouse

Greyhound race betting for betting places. A new race runs every 90 seconds, unless an admin changes the timing.

- **Admin** (`/admin`) controls everything: races, timing, odds, dogs, accounts, balances, bets, settings, and a log of
  every change.
- **Players** (`/`) run a place of their own. They take cash from customers and sell them printed tickets. The stake
  comes out of the player's balance and winnings go into it when the race ends. Scanning a ticket says whether it won,
  and the player hands over the cash.
- **Anyone else** who opens `/` gets the odds and the races, for a TV on the wall.

There are four kinds of bet:

| Bet | Dogs | Wins when |
| --- | --- | --- |
| Win | 1 | It finishes first. |
| Place | 1 | It finishes first or second. |
| Quinella | 2 | They finish first and second, in any order. |
| Exacta | 2 | They finish first and second, in the order picked. |

When betting closes the race fills the screen, and then it is back to the odds.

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

Nobody can pick a winner or see one early, admins included. The draw is fixed before betting opens and its fingerprint
is shown to players, so the result can be checked afterwards.

## Buying credits

1. An admin enters the Telebirr number and CBE account on the Settings page. Until then players can't send payments.
2. The player sends the money, opens "Add money", and gives the amount with the transaction ID, a screenshot, or both.
3. It shows up on the admin Payments page. The admin finds the money in their own Telebirr or CBE account, then accepts
   it, and the credits are added at once. Or they refuse it with a reason, which the player sees.

One birr buys 2 credits: `CREDITS_PER_BIRR` in `lib/deposits.ts`. On tickets a credit is one birr of cash, so
the difference is what a player earns. Credits can't be turned back into money.

### In a Telegram group

Payments can also be decided in a Telegram group. This needs the site to be online, as Telegram has to reach it.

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
- `lib/racing.ts`: odds, draw and bet rules
- `lib/schedule.ts`: which race is on, and the rules it runs by
- `lib/betting.ts`: checking bets, payouts and refunds
- `lib/house.ts`: stake limits and the other settings
- `lib/read-barcode.ts`: reading a barcode with a phone's camera, using [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT)
- `scripts/phone.ts`, `lib/certificate.ts`: the site over HTTPS for a phone on the same Wi-Fi
- `lib/tickets.ts`, `lib/barcode.ts`: selling, checking and paying tickets
- `lib/deposits.ts`: payments that players send, for an admin to check
- `lib/telegram.ts`, `app/telegram`: payments in a Telegram group
- `lib/sign-up.ts`, `lib/sms.ts`: joining with a code sent by SMS
- `lib/admin.ts`: everything the admin pages read and change
- `lib/dogs.ts`: the dogs a new database starts with
- `lib/race-plan.ts`: where each dog is at every moment
- `lib/race-view.ts`, `lib/race-ground.ts`: draw the race, camera and zoom, from the images in `public/race`
- `lib/commentary.ts`: what the commentator says and when
- `lib/race-sound.ts`: crowd, hare, traps, paws and commentator
- `art/`: the scripts that made the pictures and recordings

## The commentator and new dogs

Add and rename dogs on the admin Dogs page. The commentator has recorded lines for the 36 names in `lib/dogs.ts`, and
calls any other dog by its trap: "Trap Four hits the front!" To record another name, add it to that file and run this.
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
