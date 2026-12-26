export type Side = 'CT' | 'T';

export interface Profile {
  id: number; nickname: string; firstName: string; lastName: string; country: string;
  steamId: string; teamId: number | null; coach: boolean;
  /** Full address of the portrait, or empty. */
  picture: string;
  /** Address of the player camera, or empty. Show it only while program.cameras is true. */
  camera: string;
}
export interface Weapon {
  name: string; type?: string; state: 'holstered' | 'active' | 'reloading';
  ammo_clip?: number; ammo_clip_max?: number;
  /** Magazines left, not bullets. For grenades how many of them the player carries. */
  ammo_reserve?: number;
}
export interface Player {
  steamid: string; name: string; team: Side;
  /** Number key that selects the player, 0 being the tenth. */
  observer_slot?: number;
  state: {
    health: number; armor: number; helmet: boolean; flashed: number; smoked: number; burning: number; money: number;
    round_kills: number; round_killhs: number; round_totaldmg: number; equip_value: number; defusekit?: boolean;
    /** Health left if the planted bomb exploded now. 0 is deadly. Only there while a bomb is planted. */
    health_c4_preview?: number;
  };
  match_stats: { kills: number; assists: number; deaths: number; mvps: number; score: number };
  weapons?: Record<string, Weapon>;
  position?: string; forward?: string;
}
export interface Team {
  id: number; name: string; shortName: string;
  /** Full address, or empty. Use logoFilter as CSS filter, so black logos stay readable on dark panels and a logo color chosen on the HUD page is used. */
  logo: string; logoFilter: string;
  side: Side;
  /** The color of the side, as chosen on the HUD page. */
  color: string;
  score: number; mapsWon: number; timeouts: number; lossStreak: number;
  /** Such as "Match point" or "Eco win". Empty when there is nothing to say or callouts are switched off. */
  callout: string;
  /** Up to five, in the order of their number keys. */
  players: (Player & { profile: Profile | null })[];
}
export interface MapEntry {
  /** Maps that are not decided yet are left out. */
  name: string; displayName: string; veto: string; vetoTeam: number;
  status: string; winner: number; score: [number, number] | number[]; current: boolean;
}
export interface Kill {
  id: string; killerName: string; killerTeam: Side; victimName: string; victimTeam: Side;
  headshot: boolean; blind?: boolean;
  /** The killer or the victim stood in smoke. */
  smoke?: boolean;
  timestamp: number; assistName?: string; assistTeam?: Side;
}
export interface Game {
  map?: { name: string; phase: string; round: number; round_wins?: Record<string, string> };
  round?: { phase: 'freezetime' | 'live' | 'over'; bomb?: 'planted' | 'defused' | 'exploded'; win_team?: Side };
  /** The spectated player. */
  player?: Player;
  allplayers?: Record<string, Player>;
  bomb?: { state: string; position: string; player?: string; countdown?: string };
  phase_countdowns?: { phase: string; phase_ends_in: string };
  grenades?: Record<string, unknown>;
  /** Numbers on this map from finished rounds, by Steam ID. Null without enough data. `duels` are opening duels won and played. */
  stats?: Record<string, { adr: number | null; kast: number | null; duels: [number, number] }>;
  /** Players who won a round of this map alone against two or more, by round number. */
  clutches?: Record<string, { id: string; count: number }>;
  /** Every kill of this map in finished rounds: round, team 1 or 2 that got it, 1 for the first kill of the round, then x, y and z of the victim.
   *  Missing during warmup and while a round is live. */
  kills?: number[][];
  /** Steam IDs of the players who are talking, also dead ones. Missing without a source for the voice chat, and CS2 is none. */
  speaking?: string[];
}
export interface HudState {
  api: 1;
  /** Scene on air. Only scenes named in hud.json cover the picture, see huds/README.md. */
  scene: string;
  transition: 'cut' | 'fade' | string;
  /** What both teams wait for, such as "Technical pause", "Halftime" or "Overtime" with "first to 16" as detail. Null when play goes on or callouts are switched off. */
  notice: { name: string; detail: string } | null;
  /** Who left the game, such as "Jonas disconnected" with "4 vs 5" as detail. Null while everyone is there or callouts are switched off. */
  disconnected: { name: string; detail: string } | null;
  /** The data of CS2 Game State Integration. Null before the first data. */
  game: Game | null;
  /** Team 1 and team 2. Team 1 stays on the left, sides change on their own. */
  teams: [Team, Team];
  match: {
    id: string; format: string; tournament: string;
    /** @deprecated Always empty. Matches have no stage any more. */
    stage: string;
    /** @deprecated Always empty. Events have no organizer any more. */
    organizer: string;
    startsAt: string | null; regulationRounds: number; overtimeRoundsPerSide: number;
  };
  maps: MapEntry[];
  /** Everyone in the database. Players in the game are in teams. */
  players: Profile[];
  kills: Kill[];
  /** Set while the Director shows a clutch or duel. `solo` is the Steam ID of the last player. */
  clutch: { duel: boolean; label: string; solo: string | null } | null;
  /** `hidden` names the layers switched off in the Director or on the HUD page: score, radar, zoom (of the radar on the planted bomb), feed, teams, stats, economy, series, sponsor, callouts, moments, logos. Logos are already empty then. */
  program: { title: string; player: string; takenAt: number; seconds: number; cameras: boolean; hidden: string[] };
  /** Values from panel.json as config.<group>.<input>. Images are full addresses. */
  config: Record<string, Record<string, any>>;
  /** Address of the PivotalOverlay images. */
  assets: string;
}
export function connectHud(render: (state: HudState) => void): () => void;
export function weaponIcon(name: string): string;
