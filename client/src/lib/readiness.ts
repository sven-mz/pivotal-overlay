import type { PcCheck } from '../config.ts';
import type { Health } from '../director/useHealth.ts';
import type { Setup, Station } from '../services/api.ts';
import type { Match, Player, Team } from '../types/catalog.ts';

export type Veto = { set: number; all: number };
/** `note` says what is missing in a sentence, `short` in two or three words. `action` names the button that leads to `to`. */
export type Todo = { key: string; title: string; note: string; short: string; action: string; to: string };

export const vetoReady = (veto?: Veto) => !!veto && veto.all > 0 && veto.set === veto.all;

/** Players per side that the game data can be matched to. A side needs five. */
export function lineups(match: Match, players: Player[]) {
  return [
    { id: match.team1_id, name: match.team1_name },
    { id: match.team2_id, name: match.team2_name },
  ].map((side) => ({ ...side, linked: players.filter((p) => p.team_id === side.id && p.steam_id && !p.is_coach).length }));
}

/** What the server knows about a match. `playing` is true while one of its maps is being played. */
export type OnAir = { age: number | null; held: boolean; outputs: number; playing: boolean; /** Why the server ignores the data. */ warning?: string };

/** What is wrong with the connection of a match. Before the start only a pause matters: the match would never go live.
    Between two maps CS2 may send nothing, so that is no problem. */
export function dataTodos(match: Match, state?: OnAir): Todo[] {
  if (!state) return [];
  const to = '/director/console/' + match.id, action = 'Open Director';
  const live = match.status === 'live';
  const data = state.held ? 'Paused' : !live ? '' : state.warning ? state.warning : state.age === null ? 'None yet'
    : state.playing && state.age > 6000 ? 'Stopped' : '';
  return [
    ...(data ? [{ key: 'data' + match.id, title: 'Game data', note: data === 'Paused' ? 'Paused, so this match cannot go live' : data, short: data, action, to }] : []),
    ...(!live || state.outputs ? [] : [{ key: 'obs' + match.id, title: 'OBS overlay', note: 'Not open in OBS', short: 'Not open', action, to }]),
  ];
}

/** What is still missing for the given matches, soonest match first. Each gap is listed once. */
export function todos(matches: Match[], teams: Team[], players: Player[], vetoes: Record<string, Veto>): Todo[] {
  const list = new Map<string, Todo>();
  const add = (todo: Todo) => { if (!list.has(todo.key)) list.set(todo.key, todo); };
  for (const match of matches) {
    const edit = `/admin/matches/${match.id}/edit`;
    if (!match.match_date) add({ key: 'date' + match.id, title: 'Start time', note: 'Not set yet', short: 'Not set', action: 'Set start', to: edit });
    const veto = vetoes[match.id];
    if (veto && !vetoReady(veto)) add({ key: 'veto' + match.id, title: 'Map veto', note: `${veto.set} of ${veto.all} maps are set`, short: `${veto.set} of ${veto.all} set`, action: 'Set veto', to: edit });
    for (const side of lineups(match, players)) {
      if (side.linked < 5) add({ key: 'players' + side.id, title: side.name + ' players', note: `${side.linked} of 5 have a Steam ID, so photos and names will be missing`, short: side.linked + ' of 5', action: 'Add players', to: '/admin/players?team=' + side.id });
      const team = teams.find((t) => t.id === side.id);
      if (team && !team.logo_url) add({ key: 'logo' + side.id, title: side.name + ' logo', note: 'Missing', short: 'Missing', action: 'Add logo', to: `/admin/teams/${side.id}/edit` });
    }
  }
  return [...list.values()];
}

/** Whether OBS and CS2 are ready for a match that has not begun, with a note for the operator. */
export function connections(health:Health|undefined) {
  if (!health) return undefined;
  const { held, age, outputs, fixed, warning, station } = health;
  const fresh = (ms?: number | null) => ms != null && ms < 6000;
  return {
    obs:outputs?{ok:true,note:'Open in OBS'}:fixed?{ok:true,note:'The fixed link is open in OBS and changes to this match on its own'}:{ok:false,note:'Not open in OBS yet'},
    data:held?{ok:false,note:'Paused, so this match cannot go live. Resume it in the Director.'}:warning?{ok:false,note:warning}:fresh(age)?{ok:true,note:'Receiving'}
      :!station?{ok:false,note:'Waiting for the game'}:fresh(station.age)?{ok:true,note:'Connected through '+station.name}:{ok:false,note:station.name+' sends no game data yet'},
  };
}

/** How the match on a station is fed. */
export function stationStatus(s: Station, match?: Match) {
  if (s.match_id && !match) return { text: 'Loading the match', ok: true };
  if (!match) return { text: 'No match', ok: true };
  if (match.status === 'completed') return { text: 'Finished. Choose the next match.', ok: true };
  if (s.age === null || s.age > 6000) return { text: 'No game data', ok: false };
  if (s.waiting) return { text: 'Waiting for a new map. CS2 still sends the previous game.', ok: false };
  if (s.warning) return { text: s.warning, ok: false };
  return { text: 'Receiving game data', ok: true };
}
/** What the app on the PC of a station says about itself. */
export function appStatus(app: NonNullable<Station['app']>) {
  const text = !app.online ? 'The app on the station PC is not connected.' : app.problem || (app.restart ? 'CS2 has a new config. Restart CS2 on the station PC.' : undefined);
  return text ? { text, ok: false } : { text: `App connected. CS2 ${app.cs2 ? 'runs' : 'is closed'}, OBS ${app.obs ? 'runs' : 'is closed'}.`, ok: true };
}

/** One line of the setup check. Without `ok` it is not needed or cannot be told. `fix` names what the button next to it does. */
export type Check = { key: string; title: string; ok?: boolean; note: string; fix?: 'install' | 'start' | 'add' | 'director' | 'stations' | 'settings' };

/** Checks the server PC for a match before the show. `pc` is what only the app sees there, and its lines are left out without it.
    CS2 and OBS of a match on a paired station are on the PC of that station, so `stationChecks` has them. */
export function setupChecks({ setup, health, match, pc, station, console }: {
  setup: Setup; health?: Health; match?: Match; pc?: PcCheck; /** The one the match is on. */ station?: Station; /** Console port of CS2. */ console: number;
}): Check[] {
  const { config, network } = setup, elsewhere = !!station?.app, { obs, data } = connections(health) ?? {};
  const list: Check[] = [];
  if (!elsewhere) {
    // CS2 on another PC without the app is fine as long as its data arrives.
    list.push({ key: 'cs2', title: 'CS2', ...(setup.cs2 ? { ok: true, note: 'Found on the server PC' }
      : { ok: data?.ok ? undefined : false, note: 'Not found on the server PC. Install it there, or download the config from the match for the PC that has it.' }) });
    if (setup.cs2) {
      const fits = match && config?.match === match.id;
      list.push({ key: 'config', title: 'CS2 config', ...(!config ? { ok: false, note: 'Not installed yet. Install it, then restart CS2.', fix: 'install' as const }
        : !config.here ? { ok: false, note: 'It leads to another port or server. Install it again, then restart CS2.', fix: 'install' as const }
        : !match ? { note: config.station ? 'Belongs to ' + config.station : 'Installed' }
        : fits ? { ok: true, note: config.station ? `Belongs to ${config.station}, which has this match` : 'Belongs to this match' }
        : { ok: false, note: `Belongs to ${config.station ?? 'another match'}. Install it for this match, then restart CS2.`, fix: 'install' as const }) });
    }
    if (pc) list.push({ key: 'port', title: 'Console port', ...(pc.cs2.port ? { ok: true, note: `Open on ${console}, so fixed observer keys work` }
      : { ok: false, note: pc.cs2.runs ? `CS2 runs without console port ${console}, which fixed observer keys need. Close CS2, then start it here.` : 'CS2 is closed. Start it here.', fix: 'start' as const }) });
    if (pc) list.push({ key: 'obs', title: 'OBS', ok: pc.obs.ok, note: pc.obs.ok ? 'Runs, and its WebSocket server is on' : pc.obs.text ?? 'OBS does not answer.' });
  }
  if (match) {
    if (!elsewhere) {
      const paths = ['/overlay/' + match.id, '/overlay/live', ...(station ? ['/overlay/station/' + station.id] : [])];
      const scene = pc?.obs.overlays.find((o) => paths.includes(o.path))?.scene, other = pc?.obs.overlays[0]?.scene;
      if (scene || obs) list.push({ key: 'overlay', title: 'Overlay', ...(scene ? { ok: true, note: `In the OBS scene ${scene}` } : obs?.ok ? obs
        : { ok: false, fix: 'add' as const, note: other ? `The OBS scene ${other} shows another match or station. Open the scene for this match in OBS, then add the overlay.`
          : pc?.obs.ok ? 'In no OBS scene yet. Open the scene for the match in OBS, then add the overlay.' : 'Not open in OBS yet. Add the OBS link of the match as a browser source.' }) });
    }
    if (data && !elsewhere) list.push({ key: 'data', title: 'Game data', ...data, fix: data.ok ? undefined : station ? 'stations' : 'director' });
  }
  const { open, port, reached } = network;
  list.push({ key: 'network', title: 'Other PCs', ...(!open ? { note: 'Cannot connect. Only needed when OBS, CS2 or the Director runs on another PC.', fix: 'settings' as const }
    : reached !== null ? { ok: true, note: `Another PC has reached port ${port}` }
    : pc?.reachable === false ? { ok: false, note: 'The Windows firewall keeps them out. In Windows Security, choose Firewall, Allow an app, and tick Pivotal Overlay for private networks. This network must be set to private.' }
    : { ok: pc?.reachable, note: `${pc?.reachable ? 'The Windows firewall lets them in. ' : ''}None has connected since the start. To be sure, open the address of this PC with port ${port} in a browser on another one.` }) });
  return list;
}

/** Checks a paired station, from what its app and the server know. */
export function stationChecks(station: Station & { app: NonNullable<Station['app']> }, match?: Match, health?: Health): Check[] {
  const { app } = station, state = appStatus(app), fed = stationStatus(station, match), obs = connections(health)?.obs;
  const program = (key: string, title: string, runs: boolean, closed: string): Check => ({ key, title, ok: runs, note: runs ? 'Runs' : closed });
  return [
    { key: 'app', title: 'App', ok: state.ok, note: state.ok ? 'Connected, and the CS2 config is up to date' : state.text },
    // What was heard last says nothing about now.
    ...(app.online ? [program('cs2', 'CS2', app.cs2, 'Closed. Press Start CS2 in the app there.'), program('obs', 'OBS', app.obs, 'Closed. Start it there.')] : []),
    ...(match && obs ? [{ key: 'overlay', title: 'Overlay', ok: obs.ok, note: obs.ok ? obs.note : 'Not open in OBS yet. Press Add to OBS in the app there.' }] : []),
    { key: 'data', title: 'Game data', ok: match ? fed.ok : undefined, note: match ? fed.text : 'No match is on this station.', fix: match && fed.ok ? undefined : 'stations' },
  ];
}
