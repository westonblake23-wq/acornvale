# Acornvale

Acornvale is a phone-first idle RPG. Your hero stands in a side-view grove, fights on their own, and keeps earning experience and **gleams** (the game's gold) after you leave. Come back to a "while you were away" summary, spend points, buy gear, and walk into harder groves.

Other people in the same grove show up live. There is a shared chat and a level leaderboard. Progress is saved on the server, so the same name and 4-digit PIN open the hero on another phone.

This is an original prototype: the names, creatures, and pictures are not from MapleStory or any other game. Art is drawn in the browser with canvas and CSS.

## Run it on this computer

You need Node.js 20 or newer.

```bash
cd acornvale
npm install
npm start
```

Open http://localhost:8787

On a phone sharing the same Wi-Fi, use the `Network:` address printed in the terminal, for example `http://192.168.1.20:8787`.

Stop the server with Ctrl+C. It saves heroes to `data/players.json` on the way out.

```bash
npm test
```

## Play

1. Pick a hero name (2–16 letters, numbers, or underscores) and a 4-digit PIN. A new name creates a hero. The same pair signs you back in.
2. Choose Warrior, Mage, Archer, or Thief. Auto-Hunt is on, so the hero walks, climbs, jumps, and fights. Turn Auto off to play with the touch buttons: move, climb, jump, skill, and hit.
3. Put stat points into the highlighted stat. Learn the active skill so it fires by itself.
4. Buy gear in the grove you are standing in, then equip it from the pack.
5. When your level is high enough, travel from the World tab. Locked groves say so.
6. Town is the shared chat and the level ranks. Heroes in your grove stand on the rear ledge.

Leaving the tab, locking the phone, or closing the browser stops the live fight. The next sign-in simulates up to **12 hours** of that time and shows what you earned. A short gap under 8 seconds is ignored. Dying in a grove just knocks the hero down for a moment; nothing is lost.

The PIN stops a stranger who knows the name. It is not strong security: don't reuse a PIN you care about. Too many wrong tries from one network pause that name for a few minutes.

## Put it on a phone, for real

The live page has to be one Node process with a disk that survives restarts. Two copies will split the online list and can overwrite each other's save. After a restart, enter the same name and PIN again (the session cookie is forgotten; the hero is not).

HTTPS is what makes "Add to Home Screen" install cleanly. A plain `http://` LAN address still plays.

### Docker on a small server

```bash
docker build -t acornvale .
docker run -d --name acornvale -p 8787:8787 \
  -e DATA_DIR=/data -e TRUST_PROXY=1 \
  -v acorn-data:/data \
  --restart unless-stopped \
  acornvale
```

Put Caddy or nginx in front for HTTPS, then open that address on the phone and use **Share → Add to Home Screen** (iPhone) or the browser menu **Install app** / **Add to Home screen** (Android).

### Fly.io

[`fly.toml`](fly.toml) expects one machine and a volume mounted at `/data`.

```bash
fly launch --no-deploy
fly volumes create acorn_data --size 1
fly deploy
```

Open the `https://….fly.dev` URL on the phone.

### Railway, Render, or a similar host

1. Push this folder to a Git host and create a web service from it.
2. Start command: `npm start`. Build command: `npm install`.
3. Add a persistent disk mounted at `/data`.
4. Set `DATA_DIR=/data` and `TRUST_PROXY=1`.
5. Run **one** instance, not an autoscaled fleet.
6. Turn off sleep if the host has it. A sleeping server can't show other players, though offline progress still applies the next time it wakes, up to 12 hours.
7. Open the HTTPS URL on the phone and add it to the home screen.

## Useful knobs

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8787` | HTTP and WebSocket port |
| `DATA_DIR` | `./data` | Folder for `players.json` |
| `TRUST_PROXY` | unset | Set to `1` behind a reverse proxy so PIN lockouts use the visitor's address |

## What is in the box

- `server/` — fight math, offline catch-up, accounts, and the WebSocket server
- `public/` — the phone UI, install manifest, and service worker
- Gleams drop from monsters. Gear has common, fine, and rare versions. Five groves: Clover Crossing, Lantern Orchard, Ember Hollow, Glassmarsh, and Moonspire.

## Screenshots

Phone-sized viewport (390×844):

![Manual play across platforms](docs/screenshots/phone-manual.png)

![Auto-Hunt on](docs/screenshots/phone-auto.png)

![Two heroes moving on the same map](docs/screenshots/phone-two-players.png)

![Bloom Keeper, the grove elite](docs/screenshots/phone-boss.png)
