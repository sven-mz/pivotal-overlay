/**
 * Mock CS2 game state data for use in the template editor preview mode.
 * Provides realistic-looking data without requiring a live CS2 connection.
 */
import type { CS2GameState, CS2Weapon } from '../types/gamestate';

const ct = (
  steamId: string,
  name: string,
  slot: number,
  health: number,
  armor: number,
  helmet: boolean,
  money: number,
  kills: number,
  assists: number,
  deaths: number,
  primaryName: string,
  primaryType: CS2Weapon['type'],
  defusekit = false,
): [string, NonNullable<CS2GameState['allplayers']>[string]] => [
  steamId,
  {
    steamid: steamId,
    name,
    observer_slot: slot,
    team: 'CT',
    activity: 'playing',
    state: {
      health,
      armor,
      helmet,
      flashed: 0,
      smoked: 0,
      burning: 0,
      money,
      round_kills: 0,
      round_killhs: 0,
      round_totaldmg: 0,
      equip_value: 5000,
      defusekit,
      angle: 0,
    },
    match_stats: { kills, assists, deaths, mvps: 2, score: kills * 2 },
    weapons: {
      weapon_0: { name: primaryName, paintkit: 'default', type: primaryType, state: 'active', ammo_clip: 30, ammo_clip_max: 30, ammo_reserve: 3 },
      weapon_1: { name: 'weapon_usp_silencer', paintkit: 'default', type: 'Pistol', state: 'holstered' },
      weapon_2: { name: 'weapon_knife', paintkit: 'default', type: 'Knife', state: 'holstered' },
      weapon_3: { name: 'weapon_smokegrenade', paintkit: 'default', type: 'Grenade', state: 'holstered' },
    },
  },
];

const tr = (
  steamId: string,
  name: string,
  slot: number,
  health: number,
  armor: number,
  helmet: boolean,
  money: number,
  kills: number,
  assists: number,
  deaths: number,
  primaryName: string,
  primaryType: CS2Weapon['type'],
): [string, NonNullable<CS2GameState['allplayers']>[string]] => [
  steamId,
  {
    steamid: steamId,
    name,
    observer_slot: slot,
    team: 'T',
    activity: 'playing',
    state: {
      health,
      armor,
      helmet,
      flashed: 0,
      smoked: 0,
      burning: 0,
      money,
      round_kills: 0,
      round_killhs: 0,
      round_totaldmg: 0,
      equip_value: 4500,
      angle: 180,
    },
    match_stats: { kills, assists, deaths, mvps: 1, score: kills * 2 },
    weapons: {
      weapon_0: { name: primaryName, paintkit: 'default', type: primaryType, state: 'active', ammo_clip: 30, ammo_clip_max: 30, ammo_reserve: 3 },
      weapon_1: { name: 'weapon_glock', paintkit: 'default', type: 'Pistol', state: 'holstered' },
      weapon_2: { name: 'weapon_knife', paintkit: 'default', type: 'Knife', state: 'holstered' },
      weapon_3: { name: 'weapon_flashbang', paintkit: 'default', type: 'Grenade', state: 'holstered' },
    },
  },
];

/** Map data for de_mirage — used to render the Radar component in preview mode. */
export const MOCK_MAP_DATA = {
  radar_url: '/images/radars/de_mirage.svg',
  radar_lower_url: null as string | null,
  pos_x: -3230,
  pos_y: 1713,
  scale: 5.0,
  threshold: null as number | null,
};

// Approximate world positions for each mock player on de_mirage (for radar dots)
const MOCK_POSITIONS: Record<string, { position: string; forward: string }> = {
  '7600000001': { position: '866,-481,96',    forward: '-1,0,0' },  // Kesto  — A site CT
  '7600000002': { position: '-1767,-701,96',  forward: '0,1,0'  },  // Brynn  — B site CT
  '7600000003': { position: '-451,-993,96',   forward: '1,0,0'  },  // Volta  — mid CT
  '7600000004': { position: '-85,-920,96',    forward: '0,1,0'  },  // Juno   — connector
  '7600000005': { position: '-1913,-628,96',  forward: '1,0,0'  },  // Pike   — B window
  '7600000006': { position: '-85,-2675,96',   forward: '0,-1,0' },  // Rook   — T spawn
  '7600000007': { position: '208,-2310,96',   forward: '-1,0,0' },  // Tarn   — T ramp
  '7600000008': { position: '-670,-2237,96',  forward: '0,-1,0' },  // Osric  — T short
  '7600000009': { position: '-1036,-1871,96', forward: '1,0,0'  },  // Cinder — cat
  '7600000010': { position: '-2133,-1359,96', forward: '1,0,0'  },  // Vex    — T apts
};

export const MOCK_GAME_STATE: CS2GameState = {
  map: {
    mode: 'competitive',
    name: 'de_mirage',
    phase: 'live',
    round: 12,
    team_ct: { score: 7, consecutive_round_losses: 1, timeouts_remaining: 1, matches_won_this_series: 0 },
    team_t:  { score: 5, consecutive_round_losses: 2, timeouts_remaining: 1, matches_won_this_series: 0 },
    num_matches_to_win_series: 1,
    current_spectators: 0,
    souvenirs_total: 0,
  },
  round: { phase: 'live' },
  phase_countdowns: { phase: 'live', phase_ends_in: '95' },
  allplayers: Object.fromEntries(
    [
      // CT side
      ct('7600000001', 'Kesto',  1, 100, 100, true,  800,  18, 4, 5, 'weapon_m4a1_silencer', 'Rifle',       true),
      ct('7600000002', 'Brynn',  2, 100, 100, true,  2200, 14, 5, 7, 'weapon_awp',           'SniperRifle', false),
      ct('7600000003', 'Volta',  3,  80, 100, true,  650,  10, 6, 8, 'weapon_m4a4',          'Rifle',       false),
      ct('7600000004', 'Juno',   4,  45,  50, false, 1500, 12, 3, 6, 'weapon_famas',         'Rifle',       false),
      ct('7600000005', 'Pike',   5, 100, 100, true,  3100,  8, 7, 9, 'weapon_aug',            'Rifle',      true),
      // T side
      tr('7600000006', 'Rook',   6, 100, 100, true,  1200, 20, 3, 4, 'weapon_ak47',          'Rifle'),
      tr('7600000007', 'Tarn',   7, 100, 100, true,  900,  15, 2, 6, 'weapon_awp',           'SniperRifle'),
      tr('7600000008', 'Osric',  8,  70, 100, true,  550,  11, 4, 7, 'weapon_ak47',          'Rifle'),
      tr('7600000009', 'Cinder', 9, 100,  50, false, 4200, 13, 5, 5, 'weapon_ak47',          'Rifle'),
      tr('7600000010', 'Vex',    0,  25,   0, false, 750,   7, 6, 8, 'weapon_deagle',        'Pistol'),
    ].map(([id, p]) => [id, { ...p, ...MOCK_POSITIONS[id] }])
  ),
  // Spectated player (Kesto)
  player: {
    steamid: '7600000001',
    name: 'Kesto',
    observer_slot: 1,
    team: 'CT',
    activity: 'playing',
    state: {
      health: 100,
      armor: 100,
      helmet: true,
      flashed: 0,
      smoked: 0,
      burning: 0,
      money: 800,
      round_kills: 1,
      round_killhs: 1,
      round_totaldmg: 115,
      equip_value: 5000,
      defusekit: true,
      angle: 45,
      ammo_main: 24,
      ammo_reserve: 3,
    },
    match_stats: { kills: 18, assists: 4, deaths: 5, mvps: 3, score: 41 },
    weapons: {
      weapon_0: { name: 'weapon_m4a1_silencer', paintkit: 'default', type: 'Rifle',   state: 'active',    ammo_clip: 24, ammo_clip_max: 25, ammo_reserve: 3 },
      weapon_1: { name: 'weapon_usp_silencer',  paintkit: 'default', type: 'Pistol',  state: 'holstered' },
      weapon_2: { name: 'weapon_knife',          paintkit: 'default', type: 'Knife',   state: 'holstered' },
      weapon_3: { name: 'weapon_smokegrenade',   paintkit: 'default', type: 'Grenade', state: 'holstered' },
      weapon_4: { name: 'weapon_flashbang',      paintkit: 'default', type: 'Grenade', state: 'holstered' },
    },
  },
};
