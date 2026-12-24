import type { Health } from '../director/useHealth.ts';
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
