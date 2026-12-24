import {GSI_URL} from '@/config';
import {gsiApi} from '@/services/api';
import {download} from '@/lib/csv';
import type {CS2GameState} from '@/types/gamestate';
import type {Match} from '@/types/catalog';

export const matchName = (m:Match)=>m.team1_name+' vs '+m.team2_name;
/** With 'live' as the ID the link always shows the current match. */
export const overlayUrl = (id:string)=>window.location.origin+'/overlay/'+id;
/** The list a match is in. */
export const listPath = (m?:Match)=>m?.status==='completed'?'/admin/completed':'/admin/matches';
export const bestOf = (format:string)=>'Best of '+format.replace(/\D/g,'');

/** Score from team 1's point of view, whichever side it plays. */
export function scoreOf(game:CS2GameState|null) {
  const map = game?.map;
  if (!map) return null;
  const flipped = game.team1Side==='T';
  return {first:flipped?map.team_t.score:map.team_ct.score,second:flipped?map.team_ct.score:map.team_t.score};
}
/** The colors of CT and T from the settings of a HUD. */
export function hudColors(settings?:string) {
  const {ct_color:CT='#6daeff',t_color:T='#ffac55'}:Partial<Match> = JSON.parse(settings || '{}');
  return {CT,T};
}
/** The colors of team 1 and team 2 on the sides they play now. */
export function sideColors(match:Match,game:CS2GameState|null) {
  const {CT:ct,T:t} = hudColors(match.hud_settings);
  return game?.team1Side==='T'?[t,ct]:[ct,t];
}
/** Text in a team color, darker in the light theme. */
export const ink = (color:string)=>({color:`oklch(from ${color} min(l, var(--team-light)) c h)`});
export const rulesOf = (m:Match)=>({reg:m.max_regulation_rounds || 24,half:m.overtime_rounds_per_side || 3});
const names:Record<string,string> = {de_dust2:'Dust II',de_cbble:'Cobblestone'};
export function mapName(code='') {
  const plain = code.replace(/^[a-z]+_/,'');
  return names[code] ?? plain.charAt(0).toUpperCase()+plain.slice(1);
}

/** CS2 only reads the file under this name. */
export const saveConfigFile = (data:string)=>download('gamestate_integration_pivotaloverlay.cfg',data,'text/plain');
export async function downloadConfig(match:Match) {
  const {data} = await gsiApi.config(match.id,GSI_URL);
  saveConfigFile(data);
}

/** "Mirage, round 5". Before the first and after the last round only the map. */
export const mapRound = (map: { name: string; phase: string; round: number }) =>
  mapName(map.name) + (map.phase === 'warmup' ? ', warmup' : map.phase === 'gameover' ? ', ended' : `, round ${map.round + 1}`);
