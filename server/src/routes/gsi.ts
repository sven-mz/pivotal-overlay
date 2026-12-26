import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {Router,type Request,type Response} from 'express';
import {configName,findCs2,gsiConfig,hudConfigs} from '../cs2';
import {matchExists,matchName} from '../database/matches';
import db from '../database/schema';
import {LiveMatch} from '../liveMatch';
import {desktop} from '../paths';
import {playback,recordPacket} from '../recorder';
import {StationLink} from '../stationLink';
import {stationByToken} from '../stations';

/* ---------- The config that makes CS2 send its data ---------- */

function tokenFor(id: string) {
  db.prepare('INSERT OR IGNORE INTO gsi_tokens VALUES (?,?)').run(id, randomBytes(32).toString('hex'));
  return (db.prepare('SELECT token FROM gsi_tokens WHERE match_id=?').get(id) as {token:string}).token;
}
/** For a PC this server cannot write to. */
export function sendConfig(req:Request, res:Response, token:string) {
  const server = req.body?.server;
  if (typeof server !== 'string' || !/^https?:\/\/[\w.:[\]-]+$/.test(server)) return res.status(400).json({error:'Invalid server address.'});
  return res.set('Cache-Control', 'no-store').type('text').send(gsiConfig(server + '/api/gsi', token));
}
/** The match that gets the data sent with a token. */
export const matchOf = (token:string) => (db.prepare('SELECT match_id FROM gsi_tokens WHERE token=? UNION ALL SELECT match_id FROM stations WHERE token=?').pluck().get(token,token) ?? null) as string|null;
/** Token and address of the config that is in CS2 on this PC, or undefined without one. */
export function installedConfig(file:string) {
  try {
    const text = fs.readFileSync(file,'utf8'), value = (key:string) => new RegExp(`"${key}"\\s+"([^"]+)"`).exec(text)?.[1] ?? '';
    return {token:value('token'),uri:value('uri')};
  } catch {return undefined;}
}
/** The live match that is fed through the installed config and not through the new one. */
function losesData(file:string, token:string) {
  const old = installedConfig(file)?.token;
  const id = old && old!==token ? matchOf(old) : null;
  if (!id || id===matchOf(token) || id===playback.id) return undefined;
  return matchName(id,'live');
}
/** Writes a config into CS2 on the PC that runs this server. */
export const installConfig = (host:string, port:number) => (req:Request, res:Response, token:string) => {
  const folder = findCs2();
  if (!folder) return res.status(404).json({error:'CS2 was not found on the server PC. Download the config, or set STEAM_PATH in ' + (desktop ? 'a file .env in the data folder, then quit and open the app.' : 'server/.env.')});
  const address = ['0.0.0.0','::','localhost','::1'].includes(host) ? (host === '::1' ? '[::1]' : '127.0.0.1') : host;
  const file = path.join(folder, configName);
  // Scripts send no `live` and are not asked.
  const loses = req.body?.live===false ? losesData(file, token) : undefined;
  if (loses) return res.status(409).json({live:true,error:`CS2 on this PC sends its data to the live match ${loses}. With the new config that match gets no more game data once CS2 restarts.`});
  try {
    fs.writeFileSync(file, gsiConfig('http://' + address + ':' + port + '/api/gsi', token));
    for (const [name, text] of Object.entries(hudConfigs)) fs.writeFileSync(path.join(folder, name), text);
  }
  catch { return res.status(500).json({error:'Could not write to ' + folder + '. Download the config instead.'}); }
  return res.json({folder});
};

/** Game data from CS2, and the configs for it. */
export function gsiRouter(install:ReturnType<typeof installConfig>) {
  const router=Router();
  router.post('/token/:id',(req,res)=>{
    const id=req.params.id;
    if(!matchExists(id)) return res.sendStatus(404);
    return res.set('Cache-Control','no-store').json({token:tokenFor(id)});
  });
  for(const [name,give] of [['config',sendConfig],['install',install]] as const)router.post(`/${name}/:id`,(req,res)=>{
    const id=String(req.params.id);
    return matchExists(id)?give(req,res,tokenFor(id)):res.sendStatus(404);
  });
  /** The configs that hide and restore the HUD of CS2, for a PC this server cannot write to. */
  router.get('/hud/:name', (req, res) => {
    const name = req.params.name;
    return Object.keys(hudConfigs).includes(name) ? res.attachment(name).type('text').send(hudConfigs[name]) : res.sendStatus(404);
  });
  router.post('/',(req,res)=>{
    const token=req.body?.auth?.token;
    if(typeof token!=='string') return res.sendStatus(401);
    const match=db.prepare('SELECT match_id FROM gsi_tokens WHERE token=?').pluck().get(token) as string|undefined;
    const station=match?undefined:stationByToken(token);
    if(!match&&!station) return res.sendStatus(401);
    if(station) StationLink.of(station.id).gameArrived();
    const id=match??station?.match_id;
    // The match that plays a recording takes no other data.
    if(!id||id===playback.id) return res.sendStatus(204);
    recordPacket(id,req.body);
    return res.sendStatus(LiveMatch.of(id).receive(req.body,station));
  });
  router.get('/state/:id',(req,res)=>{
    if(!matchExists(req.params.id)) return res.sendStatus(404);
    return res.type('json').send(LiveMatch.peek(req.params.id).latest||'{}');
  });
  return router;
}
