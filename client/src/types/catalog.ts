import type {MapRow} from '@/director/Scenes';
import type {Profile} from '@/pages/overlay/Camera';

export type Named = {id:number;name:string};
export type Team = Named & {short_name:string;logo_url:string|null;/** How many matches it plays in, in the list of all teams. */matches?:number};
export type Tournament = Named & {hud_name?:string;ruleset_name?:string};
export type Player = Profile & {first_name:string;last_name:string;country?:string;team_name?:string;team_short_name?:string;/** The live match the player is in, in the list of all players. */live?:string|null};
export type MapInfo = Named & {display_name:string;icon_url?:string;radar_url?:string;radar_lower_url?:string;in_active_pool:number;/** How many matches use it, in the list of all maps. */matches?:number};
export type MatchMap = MapRow & {
  veto_number:number;map_id:number;
  map_radar_lower_url?:string;map_pos_x:number;map_pos_y:number;map_scale:number;map_threshold?:number;map_zones?:string|null;
};
type Graphic = 'player_pictures'|'team_logos'|'kill_feed'|'player_stats'|'player_money'|'player_kd'|'grenades'|'bomb_timer'|'equipment_icons';
export type Match = Partial<Record<`show_${Graphic}`,string>> & {match_date?:string|null;updated_at?:string;
  tournament_id?:number|null;
  id:string;status:string;format:string;team1_id:number;team2_id:number;
  team1_name:string;team2_name:string;team1_short_name:string;team2_short_name:string;team1_logo_url?:string;team2_logo_url?:string;
  tournament_name?:string;decides_event?:number;hud_name?:string;ruleset_name?:string;
  max_regulation_rounds?:number;overtime_rounds_per_side?:number;
  hud_hidden?:string;
  ct_color?:string;t_color?:string;team_logo_color?:string;sponsor_logo_color?:string;primary_font?:string;score_bar_style?:string;
  hud_component?:string;hud_settings?:string;template_blocks_json?:string;
};
