import type { Card, Program } from '@/director/program';
import type { Replay } from '@/lib/replay';
import axios from 'axios';
import { save } from '@/lib/csv';
import { desktopServer, SERVER_URL } from '../config';

const API_BASE_URL = `${SERVER_URL}/api`;

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Kept per tab so reloads do not prompt again. Closing the tab forgets it.
const ADMIN_KEY_STORAGE = 'pivotal-admin-key';
let adminKey = sessionStorage.getItem(ADMIN_KEY_STORAGE) || '';
export function getAdminKey() {return adminKey;}
export function rememberAdminKey(key: string) {
  adminKey = key;
  sessionStorage.setItem(ADMIN_KEY_STORAGE, key);
}
export function clearAdminKey() {
  adminKey = '';
  sessionStorage.removeItem(ADMIN_KEY_STORAGE);
}
// A server that only listens on this PC does not ask for a key.
export async function adminKeyRequired(): Promise<boolean> {
  try {
    const { data } = await api.get<{keyRequired:boolean}>('/access');
    return data.keyRequired !== false;
  } catch { return true; }
}
api.interceptors.request.use(async config => {
  if (config.method !== 'get' && !config.headers.Authorization && (adminKey || await adminKeyRequired())) {
    adminKey ||= window.prompt(desktopServer ? 'Enter the admin key. The app on the server PC shows it under Settings.' : 'Enter the admin key from the server console or ADMIN_KEY')?.trim() || '';
    if (!adminKey) throw new axios.CanceledError('Admin key required');
    rememberAdminKey(adminKey);
    config.headers.Authorization = 'Bearer ' + adminKey;
  }
  return config;
});
api.interceptors.response.use(undefined, error => {
  if (error.response?.status === 401) clearAdminKey();
  return Promise.reject(error);
});

/** Saves a file that the server only gives out with the admin key. The answer holds a link that works once. */
export async function startDownload(path: string, body?: object, config?: object) {
  const { data } = await api.post<{ url: string }>(path, body, config);
  save(SERVER_URL + data.url);
}

export type Saved = { created: number; updated: number };
/** What an import would do. `changes` has a line for every record that gets other values. */
export type Plan = Saved & { changes: string[] };
/** With `check` nothing is saved and the plan comes back. `plan` is the one the operator agreed to. */
export type Bulk = { check?: boolean; plan?: Plan };
type Was = object;

// Teams
export const teamsApi = {
  getAll: () => api.get('/teams'),
  getOne: (id: number) => api.get(`/teams/${id}`),
  create: (data: object) => api.post('/teams', data),
  saveMany: (teams: object[], bulk?: Bulk) => api.post<Plan>('/teams/bulk', { teams, ...bulk }),
  update: (id: number, data: object) => api.put(`/teams/${id}`, data),
  delete: (id: number, was?: Was) => api.delete(`/teams/${id}`, { data: { was } }),
};

/** Where a player stood after the buy time. `at` holds x, y and z by seconds into the round. */
export type PositionMap = { name: string; display_name: string; radar_url: string | null; radar_lower_url: string | null;
  pos_x: number | null; pos_y: number | null; scale: number | null; threshold: number | null; zones: string | null };
export type PositionRound = { match: string; map: string; n: number; side: string; at: Record<string, number[]> };
export type Positions = { maps: PositionMap[]; rounds: PositionRound[] };

// Players
export const playersApi = {
  getAll: () => api.get('/players'),
  /** All players, and in a rehearsal its invented ones too. */
  forMatch: (match?: string) => api.get('/players', { params: { match } }),
  getOne: (id: number) => api.get(`/players/${id}`),
  positions: (id: string) => api.get<Positions>(`/players/${id}/positions`),
  create: (data: object) => api.post('/players', data),
  /** Profiles that exist keep their names unless `overwrite` is set. */
  saveMany: (players: object[], overwrite = false, bulk?: Bulk) => api.post<Plan>('/players/bulk', { players, overwrite, ...bulk }),
  update: (id: number, data: object) => api.put(`/players/${id}`, data),
  delete: (id: number, was?: Was) => api.delete(`/players/${id}`, { data: { was } }),
};

// Tournaments
export const tournamentsApi = {
  getAll: () => api.get('/tournaments'),
  getOne: (id: number) => api.get(`/tournaments/${id}`),
  create: (data: object) => api.post('/tournaments', data),
  update: (id: number, data: object) => api.put(`/tournaments/${id}`, data),
  delete: (id: number) => api.delete(`/tournaments/${id}`),
};

// Matches
/** What the page shows for a map, so a result that arrived meanwhile is not lost. `result` is null without one. */
export type ShownResult = { map_id: number; result: { winner: number | null; score1: number; score2: number } | null; live: boolean };
/** The question of the server when saving would change a live match. Sent again with `live`, the server saves it. */
export const liveQuestion = (error: unknown) => axios.isAxiosError(error) && error.response?.data?.live ? String(error.response.data.error) : undefined;
export const matchesApi = {
  getAll: () => api.get('/matches', { timeout: 4000 }),
  getOne: (id: string) => api.get(`/matches/${id}`),
  create: (data: object) => api.post('/matches', data),
  update: (id: string, data: object) => api.put(`/matches/${id}`, data),
  /** `status` is what the page shows. The server keeps a match that went live meanwhile. */
  delete: (id: string, status: string) => api.delete(`/matches/${id}`, { params: { status } }),
};

// Maps (CS2 Maps)
export const sponsorsApi = {
  getAll: () => api.get('/sponsors'),
  save: (data: object) => api.post('/sponsors', data),
  delete: (id: number, was?: Was) => api.delete(`/sponsors/${id}`, { data: { was } }),
};
export const mapsApi = {
  getAll: (activePoolOnly?: boolean) => api.get('/maps', { params: activePoolOnly ? { active_pool: 'true' } : {} }),
  getOne: (id: number) => api.get(`/maps/${id}`),
  getPoolCount: () => api.get('/maps/pool/count'),
  create: (data: object) => api.post('/maps', data),
  update: (id: number, data: object) => api.put(`/maps/${id}`, data),
  delete: (id: number, was?: Was) => api.delete(`/maps/${id}`, { data: { was } }),
};

// Match Maps (Maps in a match series)
export const matchMapsApi = {
  getAll: (matchId: string) => api.get(`/matches/${matchId}/maps`),
  /** `was` is the veto the form started from, so the server can tell that somebody else changed it. */
  updateVeto: (matchId: string, vetoes: object[], was?: object[]) => api.put(`/matches/${matchId}/maps/veto`, { vetoes, was }),
  /** A winner of null removes the result. Returns the status of the match. */
  setResult: (matchId: string, id: number, result: { winner: 1 | 2 | null; score1: number; score2: number; was: ShownResult }) =>
    api.put<{ status: string }>(`/matches/${matchId}/maps/${id}/result`, result),
};

// Upload
export const uploadApi = {
  uploadImage: (file: File) => {
    const formData = new FormData();
    formData.append('image', file);
    return api.post('/upload', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
  },
};

// Recorded rounds
export const historyApi = {
  replay: (match: string, map: string, n: number) => api.get<Replay>(`/replay/${match}/${map}/${n}`),
};

// GSI
export const gsiApi = {
  getState: (id: string) => api.get('/gsi/state/' + id),
  config: (id: string, server: string) => api.post<string>('/gsi/config/' + id, { server }, { responseType: 'text' }),
  /** Without `live` the server asks before a live match loses its game data. */
  install: (id: string, live: boolean) => api.post<{ folder: string }>('/gsi/install/' + id, { live }),
};

/** `run` changes with every start of the server. `error` tells why the last restore did not work. */
export type Backups = { run: string; restarts: boolean; error?: string; list: { file: string; time: number; size: number; reason: 'start' | 'map' | 'recovery' | 'restore' }[] };
/** What is in an export. */
export type Contents = { id: string; created: string; matches: number; teams: number; images: number; recordings: number; huds: string[] };
export const backupsApi = {
  getAll: () => api.get<Backups>('/backups', { timeout: 4000 }),
  /** Sends an export. It is only used once it is restored. */
  read: (file: File) => api.put<Contents>('/backups/import', file, { headers: { 'Content-Type': 'application/gzip' } }),
  restore: (data: ({ file: string } | { import: string }) & { live: boolean }) => api.post<{ restarts: boolean }>('/backups/restore', data),
};

/** The PC of the server. `config` is the one in its CS2: whose it is, and whether it leads to this server. `reached` is how long ago another PC got through. */
export type Setup = { cs2: boolean; config: { match: string | null; station: string | null; here: boolean } | null; network: { open: boolean; port: number; reached: number | null } };
export const setupApi = { get: () => api.get<Setup>('/setup', { timeout: 4000 }) };

/** `age` is the time since its CS2 last sent something, `waiting` that this still belongs to the previous match. */
export type Station = { id: number; name: string; match_id: string | null; waiting: boolean; age: number | null; warning?: string;
  /** Limits of the player card in the buy time. Null is the standard. */
  card: Card | null;
  /** Automation rules for every match on the station. */
  rules: Program['rules'] | null;
  /** The app in station mode on its PC. Null when none is paired. */
  app: { online: boolean; version: string; cs2: boolean; obs: boolean; restart: boolean; problem?: string } | null };
export const stationsApi = {
  getAll: () => api.get<Station[]>('/stations', { timeout: 4000 }),
  getOne: (id: string) => api.get<Station>('/stations/' + id),
  /** The server gives it the next free name. */
  create: () => api.post<Station>('/stations', {}),
  update: (id: number, data: object) => api.patch<Station>(`/stations/${id}`, data),
  /** `match` is the one the page shows on it, `live` whether it says so. */
  delete: (id: number, match: string | null, live: boolean) => api.delete(`/stations/${id}`, { params: { match: match ?? '', live: live || undefined } }),
  /** A code that pairs the app on the PC of the station. */
  pair: (id: number) => api.post<{ code: string }>(`/stations/${id}/pair`),
  unpair: (id: number) => api.delete(`/stations/${id}/pair`),
  config: (id: number, server: string) => api.post<string>(`/stations/${id}/config`, { server }, { responseType: 'text' }),
  install: (id: number, live: boolean) => api.post<{ folder: string }>(`/stations/${id}/install`, { live }),
};

/** A broadcast with its matches in order. `obs` is what the Director last heard from OBS, null if nobody told. `recorded` counts matches with a recording. */
export type Stream = { id: number; name: string; status: 'planned' | 'live' | 'over'; start_at: string | null; started_at: string | null; ended_at: string | null;
  matches: string[]; recorded: number; obs: { stream: boolean; record: boolean } | null };
export const streamsApi = {
  getAll: () => api.get<Stream[]>('/streams'),
  getOne: (id: number) => api.get<Stream>(`/streams/${id}`),
  create: (data: object) => api.post<Stream>('/streams', data),
  update: (id: number, data: object) => api.put<Stream>(`/streams/${id}`, data),
  setStatus: (id: number, status: Stream['status']) => api.patch<Stream>(`/streams/${id}`, { status }),
  delete: (id: number) => api.delete(`/streams/${id}`),
};

export default api;

export function apiError(error:unknown,fallback:string){
  const message=axios.isAxiosError(error)?error.response?.data?.error:null;
  return typeof message==='string' && message ? message : fallback;
}
