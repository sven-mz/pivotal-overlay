import type {Replay} from '../lib/replay.ts';

/** Worked out by the server from finished rounds. Null without enough data. `duels` are opening duels won and played. */
export type PlayerStats={adr:number|null;kast:number|null;duels:[number,number]};
/** A player's numbers over all recorded maps of the event, by Steam ID. */
export type Form=Record<string,{maps:number;adr:number|null;kast:number|null;kd:number}>;

/** Where players stood ten seconds after the buy time in earlier rounds on this map, by Steam ID and side. */
export type Starts=Record<string,Partial<Record<'CT'|'T',number[][]>>>;

export interface CS2GameState {
  /** Numbers on the current map, by Steam ID. Missing during warmup. */
  stats?:Record<string,PlayerStats>;
  /** Players who won a round alone against at least two, by round of the current map. */
  clutches?:Record<string,{id:string;count:number}>;
  /** Every kill of the current map in finished rounds: round, team 1 or 2 that got it, 1 for the first kill of the round, then x, y and z of the victim.
      Missing during warmup and while a round is live. */
  kills?:number[][];
  /** The round of the current map worth a replay, the best one of the last half. Missing while a round is live. */
  replay?:number;
  /** An invented round in place of a recorded one. Only previews have it. */
  film?:Replay;
  received?:number;
  /** Server time of a replayed snapshot. */
  sent?:number;
  /** When the current moment began, such as a buy time or a timeout. */
  since?:number;
  /** Only during warmup. */
  series?:{played:number;veto:number};
  /** Whether a sponsor is set up for the sponsor scene. Missing while a round is played. */
  sponsored?:boolean;
  /** Players who left the game on this map, with the side they had. `since` is when. */
  absent?:{steamid:string;name:string;team:string;since:number}[];
  events?:{clutch?:{name:string;id:string;count:number};ace?:string;eco?:boolean;opening?:{id:string;name?:string;at:number};
    /** In the first 20 seconds of a round: where players stood after ten of them, by Steam ID. Empty before that. */
    early?:Record<string,number[]>;
    /** During the buy time: a player with many kills in the last rounds. */
    hot?:{id:string;kills:number;rounds:number};
    /** During a round: the bomb dropped or picked up, or an AWP picked up from the ground, the latest one by side. */
    items?:Partial<Record<'CT'|'T',{kind:'bombDropped'|'bombPicked'|'awp';name:string;at:number}>>;
    /** The latest three or four kills of one player in this round, by side. */
    multi?:Partial<Record<'CT'|'T',{id:string;name:string;count:number;at:number}>>};
  result?: {status:string; wins1:number; wins2:number};
  team1Side?: 'CT' | 'T';
  provider?: {
    name: string;
    appid: number;
    version: number;
    steamid: string;
    timestamp: number;
  };
  map?: {
    /** Such as competitive, wingman, casual, deathmatch, custom or workshop. */
    mode: string;
    name: string;
    phase: 'warmup' | 'live' | 'intermission' | 'gameover' | 'timeout_ct' | 'timeout_t';
    round: number;
    team_ct: CS2TeamStats;
    team_t: CS2TeamStats;
    num_matches_to_win_series: number;
    current_spectators: number;
    souvenirs_total: number;
    /** How each round ended, by round number from 1. */
    round_wins?: Record<string, RoundEnding>;
  };
  round?: {
    phase: 'freezetime' | 'live' | 'over';
    bomb?: 'planted' | 'defused' | 'exploded';
    win_team?: 'CT' | 'T';
  };
  // The local spectated player
  player?: CS2Player;
  // All players in the server (Required for Radar)
  allplayers?: Record<string, CS2Player>;
  /** Steam IDs of the players who are talking. CS2 does not send this, only recordings made from a demo with voice have it. */
  speaking?: string[];
  // Active grenade effects (Required for Smoke/Fire Radar)
  grenades?: Record<string, {
    owner: string;
    type: 'smoke' | 'inferno' | 'firebomb' | 'flashbang' | 'frag' | 'decoy';
    position?: string; // "x, y, z" — not present on inferno type
    velocity?: string; // "x, y, z"
    lifetime: string;
    effecttime?: string;
    flames?: Record<string, string>; // inferno flame positions: "x, y, z"
  }>;
  /** Left out of allplayers, by Steam ID. */
  coaches?: Record<string, {name:string;team:'CT'|'T'}>;
  bomb?: {
    state: 'carried' | 'planting' | 'planted' | 'defusing' | 'defused' | 'exploded' | 'dropped';
    position: string; // "x, y, z"
    player?: string; // SteamID of carrier
    countdown?: string;
  };
  phase_countdowns?: {
    phase: 'warmup' | 'freezetime' | 'live' | 'bomb' | 'defuse' | 'over' | 'paused' | 'technical' | 'timeout_ct' | 'timeout_t' | (string & {});
    phase_ends_in: string; // Seconds as string
  };
}

/** How a round ended. T can also win by elimination after a plant. */
export type RoundEnding='ct_win_elimination'|'ct_win_defuse'|'ct_win_time'|'t_win_elimination'|'t_win_bomb'|'t_win_bomb_elimination';

interface CS2TeamStats {
  score: number;
  consecutive_round_losses: number;
  timeouts_remaining: number;
  matches_won_this_series: number;
}

export interface CS2Player {
  steamid: string;
  name: string;
  clan?: string;
  /** In the observed player: the Steam ID the camera follows. */
  spectarget?: string;
  /** Number key that selects the player. Missing when no key does. */
  observer_slot?: number;
  team: 'CT' | 'T';
  activity: 'playing' | 'menu' | 'textinput';
  position?: string; // "x, y, z"
  forward?: string;  // "x, y, z" (Directional vector)
  state: {
    health: number;
    armor: number;
    helmet: boolean;
    /** 0 to 255. CS2 may only send 0 and 1, see hooks/flash.ts. */
    flashed: number;
    smoked: number;   // 0-255
    burning: number;  // 0-255
    money: number;
    round_kills: number;
    round_killhs: number;
    round_totaldmg: number;
    /** Not in the recordings of December 2026, so CS2 does not seem to send it. */
    round_utilitydmg?: number;
    /** Health left if the planted bomb exploded now, by the distance to it. 0 is deadly. Only there while a bomb is planted. */
    health_c4_preview?: number;
    equip_value: number;
    defusekit?: boolean;
    angle: number;
    is_firing?: boolean; // Critical for the "Pulse" effect
    ammo_main?: number;      // Add this
    ammo_reserve?: number;   // Add this if needed
  };
  match_stats: {
    kills: number;
    assists: number;
    deaths: number;
    mvps: number;
    score: number;
  };
  weapons?: Record<string, CS2Weapon>;
}

export interface CS2Weapon {
  name: string;
  paintkit: string;
  type: 'Pistol' | 'Rifle' | 'SniperRifle' | 'Shotgun' | 'Machine Gun' | 'Submachine Gun' | 'Knife' | 'Grenade' | 'C4'
    | 'Taser' | 'Melee' | 'Fists' | 'Stackable' | 'Tablet' | 'BreachCharge';
  state: 'holstered' | 'active' | 'reloading';
  ammo_clip?: number;
  ammo_clip_max?: number;
  /** Magazines left, not bullets. For grenades how many of them the player carries. */
  ammo_reserve?: number;
}