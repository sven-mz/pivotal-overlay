# HUD templates

Each folder in here is one HUD. PivotalOverlay supplies the data, the admin, the Director and the scenes. The folder supplies the design. No PivotalOverlay code has to be changed, built or restarted.

## Make your own

1. Copy `huds/starter` and name the copy, for example `huds/my-hud`. Use lowercase letters, digits and `-`.
2. Change `name` in `hud.json`.
3. Open **Broadcast, HUD** in the admin. Choose your HUD at the top. It runs with sample data, CS2 is not needed. Use the scene list next to it to try every situation.
4. Edit the files and reload the page.
5. Choose the HUD in the event under **Tournaments**. The OBS link stays the same. Matches without an event use Pivotal One.

If a HUD does not show up, the HUD page says why.

## Files

| File | Purpose |
|---|---|
| `index.html` | Start page, required |
| `hud.json` | Name and options, required |
| `panel.json` | Settings shown in the admin |
| `pivotal-hud.js` | Connection to PivotalOverlay. Copy it unchanged |
| `pivotal-hud.d.ts` | Types and a description of all data |

Everything else is up to you. Use relative paths such as `hud.css`, not `/hud.css`.

### hud.json

```json
{
  "name": "My HUD",
  "version": "1.0.0",
  "author": "Me",
  "scenes": ["starting", "break"],
  "radar": { "left": 32, "top": 32, "size": 300 },
  "killfeed": { "right": 32, "top": 32 },
  "settings": { "ct_color": "#5aa9e6", "t_color": "#f2b134", "primary_font": "system-ui, sans-serif" }
}
```

- **scenes**: the scenes your HUD draws itself. All others get the plain PivotalOverlay layout, so nothing is missing.
- **radar** and **killfeed**: PivotalOverlay draws its own there. Use `true` for the default place, or leave them out and build your own. The radar goes closer while the bomb is planted, unless `zoom` is hidden.
- **settings**: default side colors, and the font of the plain scenes. The operator can change the colors on the HUD page. `teams[].color` holds the current color of the side, so use it instead of fixed colors for CT and T.

Scene names: `game`, `starting`, `teams`, `veto`, `loading`, `economy`, `round`, `clutchWin`, `ace`, `roundMvp`, `history`, `killMap`, `replay`, `mvp`, `break`, `issues`, `champion`, `results`, `sponsor`, `scoreboard`, `playerCard`, `end`.

These scenes no longer come, but a HUD that names them still works: `match`, `lineups`, `player`, `vetoStrip`, `timeout`, `technical`, `half`, `overtime`, `series` and `cameras`.

The HUD is always visible in `game`, `economy`, `round`, `ace`, `clutchWin` and `roundMvp`. If you do not name the last four, PivotalOverlay adds a strip at the bottom. `scoreboard` and `playerCard` work the same way: the HUD stays, and PivotalOverlay adds its panel unless you name them. In other scenes the HUD is visible only when it names them. `round`, `ace`, `clutchWin` and `roundMvp` come on their own at the end of a round, in every mode.

Timeouts, technical pauses, half time and the start of an overtime are not scenes. A timeout is in `teams[].callout`, the others are in `notice`. `disconnected` says who left the game. Show them in your HUD. Half time starts with `scoreboard`, `history`, `killMap` and `replay`. After them `break` stays, in turns with `sponsor`.

### panel.json

A list of groups with inputs. The types are `text`, `image`, `color`, `number`, `checkbox` and `select`. `value` is the default. An `image` is a path under `/images/` or a full https link. A `select` needs `values`. See `starter/panel.json`.

The values arrive as `config.<group>.<input>`. Saved changes reach the overlay at once. They belong to the HUD, so all events with this HUD share them.

## Data

```js
import { connectHud, weaponIcon } from './pivotal-hud.js';

connectHud(({ scene, game, teams, match, kills, program, config }) => {
  document.querySelector('#score').textContent = teams[0].score + ' : ' + teams[1].score;
});
```

The function is called on every change and at least twice a second. Change only what is different, otherwise images flicker and animations restart.

`teams` is the easiest start: team 1 is always first, with side, score, logo and players already worked out. `game` is the data of CS2 as it arrives. `pivotal-hud.d.ts` describes every field.

Respect `program.hidden` and `program.cameras`. The operator uses them to switch layers and cameras off. Sponsors are drawn above your HUD by PivotalOverlay, up to two at each place.

## React, Vue and other build tools

Copy `pivotal-hud.js` and `pivotal-hud.d.ts` into your source code.

```jsx
function App() {
  const [state, setState] = useState(null);
  useEffect(() => connectHud(setState), []);
  return state && <Score teams={state.teams} />;
}
```

With Vite, these settings are needed, because the HUD runs in a sandbox and in a subfolder:

```js
export default { base: './', server: { port: 3500, cors: true } }
```

Put `hud.json` and `panel.json` in `public`. Copy the content of `dist` to `huds/my-hud`.

To see the development server in the preview, copy the build once, choose **Open full size** on the HUD page and add `&dev=3500` to the address. This works for servers on this PC and only in the preview.

## Limits

- The page is 1920 by 1080 and is scaled by PivotalOverlay.
- HUDs run in a sandbox. They cannot use the PivotalOverlay API, local storage or cookies. Still, install only HUDs from people you trust: they can load content from the internet and see the match data, including camera addresses.
- If the folder of a HUD disappears, its events show Pivotal One until it is back. Its settings are kept.
- HUDs for Lexogrine or JTs-Hud do not run here, because they expect a different connection.
