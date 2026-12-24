import type {MapRow} from '@/director/Scenes';

export const mapName=(m:Pick<MapRow,'map_name'|'map_display_name'>)=>m.map_display_name||m.map_name.replace(/^de_/,'');
/** Team names for narrow places: the short name steps in when the full one is long. */
export const shortNames=(match:{team1_name:string;team2_name:string;[key:string]:unknown})=>
  [1,2].map(n=>{const name=String(match['team'+n+'_name']);return name.length>10&&String(match['team'+n+'_short_name']||'')||name;});
/** The maps that are played, without bans and open veto steps. */
export const playable=(maps:MapRow[])=>maps.filter(m=>m.map_name&&m.veto_type!=='ban');
