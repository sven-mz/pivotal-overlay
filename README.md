# PivotalOverlay

A real-time Counter-Strike 2 overlay for OBS, with an admin and a Director to run the show. It comes as a [Windows app](#windows-app) with an installer, or [runs from the source](#run-from-the-source). Built with Electron, Node.js, Express, SQLite, React and Tailwind CSS.

![Game HUD with radar, score, kill feed, players and sponsors](docs/screenshots/hud.jpg)

## Features

- Windows app that updates itself, sets up OBS, starts CS2 and turns other PCs into stations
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

## Windows app

The installer contains everything, Node is not needed. Download `Pivotal-Overlay-Setup` from the [latest release](https://github.com/sven-mz/pivotal-overlay/releases/latest). It is not signed yet, so Windows SmartScreen warns: choose **More info**, then **Run anyway**.

Your first match:

1. Start the app, choose **Main PC** and create a match.
2. Open the match and press **Install config**, then **Start CS2**.
3. Open the scene for the match in OBS and press **Add to OBS**. The app says what to do if OBS is not ready for that.
4. Enter `exec hud_off` in the CS2 console to hide the game's own HUD. It only works in demos, on GOTV and on your own server.

Before a show, open **Broadcast > Setup check** in the admin. It checks CS2, its config, OBS, the overlay, the game data, the network and every paired station at once, and says what to do.

Good to know:

- Closing the window keeps the overlay on. Stop it with **Quit** in the tray icon.
- If the server stops by accident, it starts again on its own.
- The first start asks whether this is the main PC or a station. Choose **Main PC** if you only use one.
- The Director has a window of its own. While it is only closed, it goes on switching OBS.
- **Add to OBS** on a match puts the overlay into the scene that is open in OBS. In the Director, **OBS > Connect to OBS on this PC** needs no password.
- **Start CS2** starts the game through Steam with `-netconport`, which the fixed observer keys need. Your launch options in Steam still count.
- Add, download and delete recordings in the Director while no match is live, or under **Setup > Recording**. A downloaded one keeps its name, so another PC with the same match knows it again.
- The shortcuts of the Director can work while CS2 or OBS is in front. Switch that on in the Director under **Setup > Shortcuts**.
- New versions are downloaded in the background. **Settings** in the menu on the left installs them, but never while a match is live.
- **Settings** also opens the app to other PCs, shows the address and the admin key, and changes the port.
- Your data is in `%LOCALAPPDATA%\Pivotal Overlay\data`, which **Settings > Open data folder** opens. Updates and uninstalling leave it alone.
- To take over the data of a project folder or of another PC, use **Export data** there and **Import data** here, under **Broadcast > Backups**.
- Variables such as `STEAM_PATH` go into a file `.env` in the data folder.

## Run from the source

Without the app, on Windows or Linux. Tested with Node 24.

1. Run this in the project folder:

   ```bash
   npm start
   ```

   It installs the packages when needed, builds the client and starts the server. Stop it with Ctrl+C.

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

In the Windows app, turn on **Let other PCs connect** under **Settings**, then install the app on the other PCs too and choose **Station** there. On the main PC, press **Pair station PC** on the Stations page. The station finds the main PC on its own, so choose it there and enter the code. If it is not listed, enter the address too: the search uses UDP port 47624, which some networks and firewalls block. The app then installs the CS2 config by itself, sets fixed observer keys and tells the main PC whether CS2 and OBS run. Press **Add to OBS** there once.

Without the app on the station PC, go on with step 4. When you run it from the source, start here:

With 192.168.1.20 as the address of the server PC:

1. Set these in `server/.env`:

   ```
   SERVER_HOST=0.0.0.0
   ADMIN_KEY=<a long random text>
   ```

2. Restart with `npm start`.
3. Allow port 3000 in the Windows firewall, for the private network only. For stations with the app, also allow UDP port 47624, so they find this PC on their own.
4. Open the admin on port 3000 and enter the address on the Stations page before copying links and downloading configs.

OBS links with port 5176 keep working, but on other PCs only if the firewall allows that port too.

## Configuration

The server reads `server/.env`, Vite reads `.env` in the project root. Restart both after a change.

| Variable | File | Purpose |
| --- | --- | --- |
| `SERVER_PORT` | both | API and game data, default 3000 |
| `WS_PORT` | both | An extra port for the WebSocket. By default it is `/feed` on the server port |
| `CLIENT_PORT` | root | Second port for admin and overlay, default 5176. The only one with `npm run dev` |
| `CLIENT_ORIGINS` | server | Allowed client addresses, needed when the client is hosted elsewhere or `npm run dev` uses another address |
| `SERVER_HOST`, `ADMIN_KEY`, `REQUIRE_ADMIN_KEY` | server | See [Access and admin key](#access-and-admin-key) |
| `STEAM_PATH` | server | Steam folder, if CS2 is not found |
| `DATA_DIR` | server | A folder for database, backups, uploads, recordings and HUD templates. Existing data is not moved |
| `HUDS_DIR` | server | Another folder for HUD templates |
| `RECORDINGS_DIR` | server | Another folder for recordings |

After changing the server port, install the CS2 config again. In a downloaded config, correct the port in its `uri` line.

To host the built client elsewhere, proxy `/api`, `/health`, `/huds`, `/images` and `/feed` (with WebSocket upgrades) to the server, or set `VITE_SERVER_URL` and `VITE_WS_URL` before building. Keep `client/src/huds` and `huds` next to the server. The client build needs `server/images/radars`.

## HUD templates

Pivotal One is the built-in HUD. To make your own, copy `huds/starter`, change it and choose it in the event. Nothing has to be built or restarted. See [huds/README.md](huds/README.md).

With a data folder of its own, as in the Windows app, an update leaves `huds` alone. If the new version has a newer `starter` or guide, **Broadcast > HUD** offers to update them. It asks first if you changed them, keeps the old version in `backups` and never touches your own HUDs.

## Development

```
server/    API, game data and WebSocket
  data/      SQLite database, backups and recordings, not in git
  images/    All images, with your own in images/uploads and images/hltv, not in git
client/    Admin, Director and overlay
huds/      HUD templates, one folder each
desktop/   Windows app
```

`npm run dev` in the project folder runs both with hot reload. Add `-- --host` to open it to other PCs. To work on one part alone, use these commands in its folder:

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

### Windows app

`desktop/` is an Electron shell that runs the same server as a process of its own. Run these there after `npm install`:

| Command | |
| --- | --- |
| `npm start` | Build server and client and open the app |
| `npm run dist` | Build the installer into `desktop/dist`, on Windows |
| `npm run art` | Draw the pictures of the installer again, after a change to the logo or `installer-art.mjs`. Needs the packages in `client/` and Google Chrome |

GitHub Actions builds the installer after every change to the code. It also updates an older version with it to try that out. Every build gets the next number, such as 0.3.17. A tag with a new minor version, such as `v0.4.0`, makes a draft release. Without Git, create the release with its tag on the website as a pre-release, which the updater ignores, and clear that mark once the build has added the files. Then raise the version in `desktop/package.json` to it, so later builds count on from there. Installed apps find the update once you publish that release.

## Backups

The server saves a copy of the database in `server/data/backups` at the start, after every map and before every recovery, and keeps the last 20. In the Windows app they are in the data folder. **Broadcast > Backups** in the admin lists them and goes back to one with **Restore**. It saves the current state first, restarts the server, and goes back on its own if the server cannot start with the backup.

Uploaded images, HUD templates and recordings are not part of it. **Export data** on the same page saves everything as one `.tar.gz` file, and **Import data** takes it over on this or another PC. Import replaces the database and HUD templates with the same name, whose old version moves to `backups`. It never deletes images, recordings or other HUDs. The file holds the tokens of the CS2 configs, so keep it private. A server that was started without `npm start` or the app stops after a restore, so start it again by hand.

## Troubleshooting

The overlay shows no error messages in OBS. Open Director to see the state of the connection, and **Help** in the app for common problems.

- **Disconnected:** check that the server or the app is running and that no other program uses port 3000.
- **No game data:** check that the config is in the right folder and belongs to this match or its station, then restart CS2. A station waits for a new map unless you choose **Use the running game**.
- **Nothing in OBS:** check the link and that **Clear graphics** is not active, then refresh the browser source.

## Credits

- **Game assets:** the weapon and equipment icons, kill feed icons, radars, overhead maps, map icons and map pictures in `server/images` come from Counter-Strike 2. They belong to Valve Corporation and are not covered by the MIT license.
- **Created images:** the demo teams, players and sponsors, the Pivotal One backgrounds and silhouettes, and the app icons were made with ChatGPT.
- **Font:** Pivotal One uses [Sofia Sans Condensed](https://github.com/lettersoup/Sofia-Sans) by Lettersoup, under the [SIL Open Font License 1.1](client/src/huds/pivotal-one/fonts/OFL.txt).

## License

MIT for the code, see [Credits](#credits) for the assets. Check the rights to team logos and player portraits before you publish a broadcast.
