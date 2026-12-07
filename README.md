# Acornvale

Acornvale is a phone-first idle RPG. Your hero stands in a side-view grove, fights on their own, and keeps earning experience and **gleams** (the game's gold) after you leave. Come back to a "while you were away" summary, spend points, buy gear, and walk into harder groves.

Other people in the same grove show up live. There is a shared chat and a level leaderboard. Each account keeps one hero, so the same username and password open that character on another phone.

This is an original prototype: the names, creatures, and pictures are not from MapleStory or any other game. Art is drawn in the browser with canvas and CSS.

## Run it on this computer

You need Node.js 20 or newer.

From the repository root:

```bash
npm install
npm start
```

Open http://localhost:8787

On a phone sharing the same Wi-Fi, use the `Network:` address printed in the terminal, for example `http://192.168.1.20:8787`.

Stop the server with Ctrl+C. Without `DATABASE_URL`, it saves heroes to `data/players.json`. With `DATABASE_URL`, it saves them in Postgres.

```bash
npm test
```

## Play

1. Register a username (2–16 letters, numbers, or underscores) and a password of at least 6 characters. Log in later on any phone and the same hero is there. The phone remembers the session for 30 days.
2. Choose Warrior, Mage, Archer, or Thief. Auto-Hunt is on, so the hero walks, climbs, jumps, and fights. Turn Auto off to play with the touch buttons: move, climb, jump, skill, and hit.
3. Put stat points into the highlighted stat. Learn the active skill so it fires by itself.
4. Buy gear in the grove you are standing in, then equip it from the pack.
5. When your level is high enough, travel from the World tab. Locked groves say so.
6. Town is the shared chat and the level ranks. Heroes in your grove stand on the rear ledge.

Leaving the tab, locking the phone, or closing the browser stops the live fight. The next sign-in simulates up to **12 hours** of that time and shows what you earned. A short gap under 8 seconds is ignored. Dying in a grove just knocks the hero down for a moment; nothing is lost.

Passwords are hashed with scrypt. Too many wrong tries from one network pause that name for a few minutes. Use Log out on the Hero tab when you share a phone.

## Put it on a phone, for real

The live page has to be one Node process. Two copies will split the online list and can overwrite each other's save. On Render's free plan the disk is wiped on sleep and redeploy, so set `DATABASE_URL` to a Postgres connection string. The phone keeps its session token and signs back in after a restart.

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

### Render free Node web service

1. Create a **Web Service**, connect this repo, and choose branch `main` and runtime **Node**.
2. Build command: `npm install`. Start command: `npm start`. `package.json` allows Node 20 up through 24.
3. Set `TRUST_PROXY=1` and `DATABASE_URL` to your Postgres connection string. Leave `PORT` unset so Render can set it (the default is `10000`). The process listens on `0.0.0.0` and that port for both HTTP and the `/ws` WebSocket.
4. Keep a single instance. The free plan cannot attach a persistent disk, and the filesystem is wiped on redeploy, restart, or spin-down. Heroes live in Postgres, so they survive that. With no HTTP or WebSocket traffic the service sleeps after about 15 minutes; the next visit wakes it, and offline progress still applies up to 12 hours.
5. Open the `https://….onrender.com` URL. The page connects with `wss` on that same host. An optional health check path is `/health`.

### Railway or a similar host

1. Create a web service from this repo.
2. Start command: `npm start`. Build command: `npm install`.
3. Add a persistent disk mounted at `/data` when the host offers one.
4. Set `DATA_DIR=/data` and `TRUST_PROXY=1`.
5. Run **one** instance, not an autoscaled fleet.
6. Turn off sleep if the host has it. A sleeping server can't show other players, though offline progress still applies the next time it wakes, up to 12 hours.
7. Open the HTTPS URL on the phone and add it to the home screen.

## Useful knobs

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8787` | HTTP and WebSocket port |
| `DATA_DIR` | `./data` | Folder for `players.json` when `DATABASE_URL` is unset |
| `DATABASE_URL` | unset | Postgres connection string. When set, accounts and heroes are stored there instead of the JSON file |
| `TRUST_PROXY` | unset | Set to `1` behind a reverse proxy so login lockouts use the visitor's address |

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
