# PivotalOverlay

A real-time Counter-Strike 2 overlay for OBS, with an admin and a Director to run the show. Built with Node.js, Express, SQLite, React and Tailwind CSS.

![Game HUD with radar, score, kill feed, players and sponsors](docs/screenshots/hud.jpg)

## Features

- Live HUD from CS2 Game State Integration: players, economy, score, bomb and rounds
- Director with automatic scenes, also as a dock in OBS
- Recordings of the game data, to play a match again as a demo
- Rehearsals in the Director without a live match, with a recording or an invented map
- Streams with their matches in order, and a dashboard for the one on air, the next and the last ones
- Stations for several matches at once, each with a fixed OBS link and CS2 config
- Events with rulesets and map vetoes
- Replays of recorded rounds on the radar, in breaks and in the match history
- Alarm in the Director when game data, overlay or OBS is lost, and a Technical issues scene for lost game data
- Sponsors, player cameras, and round history as CSV or JSON
- Your own HUD templates, each with its own colors for CT and T

## Screenshots

The teams, players and sponsors are invented.

| Director | Dashboard |
| --- | --- |
| ![Director with the scene on air, the scenes up next and the scene list](docs/screenshots/director.jpg) | ![Dashboard with the stream on air, the next one and the last one](docs/screenshots/dashboard.jpg) |
| **Matches** | **1v1 duel** |
| ![Match list with the live match and the upcoming ones](docs/screenshots/matches.jpg) | ![Duel between the last two players](docs/screenshots/duel.jpg) |
| **Round replay** | **Results** |
| ![Replay of a round on the radar with its kills](docs/screenshots/replay.jpg) | ![Series result with map scores and the numbers of all players](docs/screenshots/results.jpg) |

## Quick start

Tested with Node 24.

1. Run this in the project folder:

   ```bash
   npm start
   ```

   It installs the packages when needed and starts server and client. Stop both with Ctrl+C.

2. Open `http://localhost:5176/admin/matches` and create a match.
3. Open the match and choose **Install config** under CS2 data, then restart CS2. If CS2 runs on another PC, use **Download config** and copy the file into its [config folder](#cs2-config-folder).
4. In the CS2 console, enter `exec hud_off` to hide the game's own HUD, and `exec hud_on` to bring it back. **Install config** adds both files. For another PC, download them next to **Download config** and copy them into the same folder. They switch `sv_cheats` on, so they only work in demos, on GOTV and on your own server.
5. Copy the OBS link of the match and add it as a **Browser Source** with 1920 x 1080. Leave **Shutdown source when not visible** and **Refresh browser when scene becomes active** off.

The match goes live with the first game data.

| OBS link | Shows |
| --- | --- |
| `/overlay/<matchId>` | One match |
| `/overlay/live` | The current match, if you only show one at a time |
| `/overlay/station/<number>` | The match chosen for a station |

The app explains daily use under **Help**.

### CS2 config folder

Keep the config file private, it contains a token. The folder is `game/csgo/cfg` inside the CS2 installation:

- **Windows:** `C:\Program Files (x86)\Steam\steamapps\common\Counter-Strike Global Offensive\game\csgo\cfg\`
- **Linux:** `~/.steam/steam/steamapps/common/Counter-Strike Global Offensive/game/csgo/cfg/`

## Access and admin key

- By default the server listens on 127.0.0.1 only and needs no key. Any program on this PC can then make changes.
- A key is required when `SERVER_HOST` is not a loopback address or `REQUIRE_ADMIN_KEY=true` is set. Set your own with `ADMIN_KEY`, otherwise the server prints a temporary one at startup.
- Never expose a server without a key through a tunnel, a reverse proxy or `vite --host`, and never put the key in a `VITE_` variable.
- The key protects changes only. Anyone who can reach the server can read match data and overlays, so keep it in a private network.

## Stations on other PCs

With 192.168.1.20 as the address of the server PC:

1. Set these in `server/.env`:

   ```
   SERVER_HOST=0.0.0.0
   CLIENT_ORIGINS=http://localhost:5176,http://192.168.1.20:5176
   ADMIN_KEY=<a long random text>
   ```

2. Restart with `npm start -- --host`.
3. Allow ports 3000 and 5176 in the Windows firewall, for the private network only.
4. Enter the address on the Stations page before copying links and downloading configs.

To use a name such as `server-pc`, add `http://server-pc:5176` to `CLIENT_ORIGINS` too.

## Configuration

The server reads `server/.env`, Vite reads `.env` in the project root. Restart both after a change.

| Variable | File | Purpose |
| --- | --- | --- |
| `SERVER_PORT` | both | API and game data, default 3000 |
| `WS_PORT` | both | WebSocket, default 3001 |
| `CLIENT_PORT` | root | Admin and overlay, default 5176 |
| `CLIENT_ORIGINS` | server | Allowed client addresses, needed with another client port |
| `SERVER_HOST`, `ADMIN_KEY`, `REQUIRE_ADMIN_KEY` | server | See [Access and admin key](#access-and-admin-key) |
| `STEAM_PATH` | server | Steam folder, if CS2 is not found |
| `HUDS_DIR` | server | Another folder for HUD templates |
| `RECORDINGS_DIR` | server | Another folder for recordings |

After changing the server port, install the CS2 config again. In a downloaded config, correct the port in its `uri` line.

To host the built client elsewhere, proxy `/api`, `/health`, `/huds`, `/images` and `/feed` (with WebSocket upgrades) to the server, or set `VITE_SERVER_URL` and `VITE_WS_URL` before building. Keep `client/src/huds` and `huds` next to the server. The client build needs `server/images/radars`.

## HUD templates

Pivotal One is the built-in HUD. To make your own, copy `huds/starter`, change it and choose it in the event. Nothing has to be built or restarted. See [huds/README.md](huds/README.md).

## Development

```
server/    API, game data and WebSocket
  data/      SQLite database, backups and recordings, not in git
  images/    All images, with your own in images/uploads and images/hltv, not in git
client/    Admin, Director and overlay
huds/      HUD templates, one folder each
```

`npm start` in the project folder runs both with hot reload. To work on one part alone, use these commands in its folder:

| Command | `server` | `client` |
| --- | --- | --- |
| `npm run dev` | Hot reload | Hot reload |
| `npm run build` | Production build | Production build |
| `npm test` | Database and socket tests | Unit tests |
| `npm start` | Run the build | |
| `npm run preview` | | Preview the build |
| `npm run lint` | | ESLint |
| `npm run demo` | Add two example teams and a finished BO3 | |
| `npm run replay -- --match <id>` | Play the latest recording into a test match | |

To give the built-in HUD its own version of a scene, add a default React export that accepts `SceneProps` (`client/src/director/Scenes.tsx`) at `client/src/huds/<slug>/scenes/<sceneKey>.tsx`. Render `props.children` to keep the HUD underneath. The scene keys are in `client/src/director/program.ts`, plus `duel` and `clutch`.

## Backups

The server saves a copy of the database in `server/data/backups` at the start, after every map and before every recovery, and keeps the last 20. Uploaded images in `server/images/uploads` and recordings in `server/data/recordings` are not part of it. **Help** in the app explains how to go back to a copy.

## Troubleshooting

The overlay shows no error messages in OBS. Open Director to see the state of the connection, and **Help** in the app for common problems.

- **Disconnected:** check that server and client are running and that no other program uses port 3000 or 3001.
- **No game data:** check that the config is in the right folder and belongs to this match or its station, then restart CS2. A station waits for a new map unless you choose **Use the running game**.
- **Nothing in OBS:** check the link and that **Clear graphics** is not active, then refresh the browser source.

## Credits

- **Game assets:** the weapon and equipment icons, kill feed icons, radars, overhead maps, map icons and map pictures in `server/images` come from Counter-Strike 2. They belong to Valve Corporation and are not covered by the MIT license.
- **Created images:** the demo teams, players and sponsors, the Pivotal One backgrounds and silhouettes, and the app icons were made with ChatGPT.
- **Font:** Pivotal One uses [Sofia Sans Condensed](https://github.com/lettersoup/Sofia-Sans) by Lettersoup, under the [SIL Open Font License 1.1](client/src/huds/pivotal-one/fonts/OFL.txt).

## License

MIT for the code, see [Credits](#credits) for the assets. Check the rights to team logos and player portraits before you publish a broadcast.
