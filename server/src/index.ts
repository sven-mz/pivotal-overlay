import 'dotenv/config';
import './atStart';
import {installProduction,changeProgram,cardChanged,conflicts,initial,record,recover,forget,since,lineup,playing,release,restore,settle,stageOf,type Place,sponsored,standardCard,type Program} from './production';
import {installObserver,seat,absent,forgetAbsent,serverSeries,type Absent,fixedSlots,saveSlots,safeName,keyCommands,sendConsole,gsiConfig,configName,hudConfigs,findCs2,cs2Folder} from './cs2';
import {onAir,pickCurrent} from './current';
import {accept,heard,installStations,stationByToken,stationAppRouter,stationConsole,stationForKeys,stationOf,stationSettings,stationsRouter} from './stations';
import streamsRouter,{installStreams,reportObs} from './streams';
import fs from 'node:fs';
import {answerSearches} from './discovery';
import broadcastRouter from './routes/broadcast';
import { randomBytes } from 'node:crypto';
import {mapStats} from './playerStats';
import { mismatch, playInstead, reopen, type Wrong, applyMap, setResult, validMap } from './matchEngine';
import { backup, backupAtStart, backupError } from './database/backup';
import express, { Request, Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import cors from 'cors';
import os from 'node:os';
import path from 'path';
import { initializeDatabase } from './database/schema';
import db from './database/schema';
import teamsRouter from './routes/teams';
import playersRouter from './routes/players';
import matchesRouter from './routes/matches';
import settingsRouter from './routes/settings';
import uploadRouter from './routes/upload';
import tournamentsRouter from './routes/tournaments';
import { game } from './onAir';
import mapsRouter from './routes/maps';
import matchMapsRouter from './routes/matchMaps';
import hudsRouter from './routes/huds';
import { hudsDir, syncHudTemplates } from './database/hudTemplates';
import { moveUploads, uploadsDir } from './database/uploads';
import { seedHuds } from './hudUpdates';
import { dataDir, desktop } from './paths';
import {startRecording,stopRecording,stopRecordings,recordPacket,status as recordingStatus,listRecordings,addRecording,recordingName,recordingsDir,playback,sourceOf} from './recorder';
import {backupsRouter} from './routes/backups';
import {keepTaken,RESTART} from './swap';
import {downloadsRouter,offerDownload} from './downloads';
import {playbackRouter} from './playback';

const app = express();
const PORT = parseInt(process.env.SERVER_PORT || '3000');
/** An extra port for the client, so links made while it still ran on its own keep working. */
const CLIENT_PORT = parseInt(process.env.CLIENT_PORT || '') || undefined;

backupAtStart(db);
// Initialize database
initializeDatabase();
installProduction();
installObserver();
installStations();
installStreams();
// Only the standard database owns the files in the old folders.
if (!process.env.OVERLAY_DB && !dataDir) try { moveUploads(db); } catch (e) { console.warn('Uploads could not be moved to images/uploads:', (e as Error).message); }
seedHuds();
for (const {folder,error} of syncHudTemplates(db)) console.warn('HUD template', folder, 'skipped:', error);

// Middleware
const host = process.env.SERVER_HOST || '127.0.0.1';
const origins = (process.env.CLIENT_ORIGINS ||
  'http://localhost:5176,http://127.0.0.1:5176,http://localhost:4173,http://127.0.0.1:4173').split(',');
// Only this PC can reach a loopback server, so the key is optional there.
const open = !['127.0.0.1','localhost','::1'].includes(host);
const keyRequired = open || process.env.REQUIRE_ADMIN_KEY === 'true';
const adminKey = process.env.ADMIN_KEY || randomBytes(24).toString('hex');
if (keyRequired && !process.env.ADMIN_KEY) console.log('Temporary admin key:', adminKey);
const local = [PORT, CLIENT_PORT].flatMap(port => ['localhost','127.0.0.1'].map(name => `http://${name}:${port}`));
/** Whether a page may talk to this server. A page of this server on any address is only trusted with a key:
    without one, a website could point its own name at 127.0.0.1 and pass as such a page. */
const trusted = ({origin, host: own}: {origin?:string;host?:string}) => !origin || origins.includes(origin) || local.includes(origin) ||
  (keyRequired && origin === 'http://' + own);
app.use(cors({ origin: origins }));
/** When another PC last reached this server, which is the only sure sign that it can. On this PC both ends have the same address. */
let reached: number|undefined;
app.use((req, _res, next) => {
  const {remoteAddress: from, localAddress: own} = req.socket;
  if (from && from !== own && !/^(::1$|(::ffff:)?127\.)/.test(from)) reached = Date.now();
  next();
});
app.get('/api/access', (_req, res) => {res.set('Cache-Control','no-store').json({keyRequired});});
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' ||
      (req.method === 'POST' && ['/gsi','/station-app/pair','/station-app/poll'].includes(req.path))) return next();
  if (!keyRequired) {
    // Without a key, browsers must not let other websites change local data.
    if (!trusted(req.headers)) return res.sendStatus(403);
    return next();
  }
  if (req.headers.authorization !== 'Bearer ' + adminKey) return res.sendStatus(401);
  next();
});
app.use(express.json());

// Serve uploaded files and pre-seeded images
app.use('/images/uploads', express.static(uploadsDir));
app.use('/images', express.static(path.join(__dirname, '../images')));
// HUD templates are code from others. The sandbox gives them no origin, so they cannot change anything through this API.
app.use('/huds', (_req, res, next) => {
  res.set({'Content-Security-Policy':'sandbox allow-scripts','Access-Control-Allow-Origin':'*','Cache-Control':'no-cache'});
  next();
}, express.static(hudsDir, {cacheControl:false}));

// Refresh overlay metadata after operator changes, without polling every asset.
app.use('/api',(req,res,next)=>{
  if(!['GET','HEAD'].includes(req.method) && !/^\/(director|gsi|playback|station-app)(\/|$)/.test(req.path)){
    res.on('finish',()=>{
      if(res.statusCode<300) for(const [client,id] of subscriptions) {
        if(!exists.get(id)) {
          latest.delete(id); programs.delete(id); forget(id);client.close(1008,'Match deleted');
        } else if(roles.has(client) && client.readyState===WebSocket.OPEN) client.send('{"refresh":true}');
      }
    });
  }
  next();
});
app.use('/api',broadcastRouter);

// API Routes
app.use('/api/teams', teamsRouter);
app.use('/api/players', playersRouter);
app.use('/api/matches', matchesRouter);
app.use('/api/matches/:matchId/maps', matchMapsRouter);
app.use('/api/streams', streamsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/huds', hudsRouter);
app.use('/api', tournamentsRouter);
app.use('/api/maps', mapsRouter);


const latest = new Map<string, string>();
game.players = id => Object.keys(JSON.parse(latest.get(id)||'{}').allplayers||{});
for (const row of db.prepare('SELECT * FROM results').all() as {match_id:string,snapshot:string}[])
  latest.set(row.match_id,row.snapshot);
export const wss = new WebSocketServer({ maxPayload: 1024, ...(process.env.WS_PORT ? { host, port: parseInt(process.env.WS_PORT) } : { noServer: true }) });
const roles = new Map<WebSocket,string>();
const seen = new Map<string,number>();
const rejected = new Map<string,string>();
/** Players gone from the game data, and a series score of the CS2 server that differs from ours. */
const missing = new Map<string,Absent[]>();
const disagree = new Map<string,{text:string;since:number}>();
/** At half time CS2 swaps the maps won a moment after the scores. Only a difference that lasts this long is a real one. */
const SETTLED=3000;
const held = new Set((db.prepare('SELECT match_id FROM production WHERE held=1').all() as {match_id:string}[]).map(r=>r.match_id));
/** Matches whose map was on when the server started, with the time of the start. Their last game data is gone,
    so without this an output could not tell that data is missing. */
const lost = new Map((db.prepare(`SELECT id FROM matches WHERE status='live'`).pluck().all() as string[]).filter(id=>!held.has(id)).map(id=>[id,Date.now()]));
const mapOn = db.prepare("SELECT 1 FROM match_maps WHERE match_id=? AND status='live'");
/** Since when a match waits for game data after a restart. Between two maps silence is normal. */
const lostSince = (id:string) => lost.has(id)&&mapOn.get(id)?lost.get(id):undefined;
const impressions=new Map<string,number>();
const subscriptions = new Map<WebSocket, string>();
/** Outputs on the fixed OBS link, which goes from match to match on its own. */
const follows = new WeakSet<WebSocket>();
const exists = db.prepare('SELECT 1 FROM matches WHERE id=?');

wss.on('connection', (ws, request) => {
  ws.on('error', () => ws.terminate());
  const id = new URLSearchParams(request.url?.split('?')[1]).get('matchId');
  if (!id || !exists.get(id) || !trusted(request.headers)) {
    ws.close(1008, 'Invalid match or origin');
    return;
  }
  subscriptions.set(ws, id);
  const role=new URLSearchParams(request.url?.split('?')[1]).get('role');
  if(role) roles.set(ws,role);
  if(role==='output'&&new URLSearchParams(request.url?.split('?')[1]).has('follows')) follows.add(ws);
  ws.on('close', () => {subscriptions.delete(ws);roles.delete(ws);});
  ws.on('message',raw=>{
    if(role!=='output'||id===playback.id) return;
    try {
      const {sponsor,seconds}=JSON.parse(raw.toString());
      if(!Number.isSafeInteger(sponsor)||!Number.isInteger(seconds)||seconds<0||seconds>30) return;
      const key=id+'/'+sponsor;
      if(Date.now()-(impressions.get(key)||0)<900) return;
      if(!db.prepare('SELECT 1 FROM assignments a JOIN matches m ON m.tournament_id=a.tournament_id WHERE m.id=? AND sponsor_id=?').get(id,sponsor))return;
      impressions.set(key,Date.now());
      db.prepare(`INSERT INTO exposures VALUES (?,?,?,?) ON CONFLICT(match_id,sponsor_id) DO UPDATE SET
        impressions=impressions+excluded.impressions,seconds=seconds+excluded.seconds`).run(id,sponsor,seconds===0?1:0,seconds);
    } catch {return;}
  });
  if (programs.has(id) || stationSettings(id) || lostSince(id)) ws.send(JSON.stringify({director:outgoing(id),sent:Date.now()}));
  const snapshot = latest.get(id);
  // The send time lets an output on another computer correct its clock.
  if (snapshot) ws.send(snapshot.slice(0,-1)+',"sent":'+Date.now()+'}');
});

const programs = new Map<string,Program>();
/** Where each match stood in its last packet. */
const places = new Map<string,Place>();
for(const row of db.prepare('SELECT match_id, program FROM production WHERE program IS NOT NULL').all() as {match_id:string;program:string}[]){
  programs.set(row.match_id,restore(row.program));
}
/** The program as outputs and the Director get it, with the rules and player card limits that count for this match.
    What the match sets itself comes first, then its station, then the standard. */
function outgoing(id:string) {
  const program=programs.get(id)||initial, station=stationSettings(id);
  return {...program,lost:lostSince(id),rules:{...station?.rules,...program.rules},ownRules:Object.keys(program.rules),station:station?.name,
    card:program.ownCard??station?.card??standardCard,cardStation:!program.ownCard&&station?.card?station.name:undefined};
}
// Fixed number keys for the observer. Saved only once CS2 has accepted them, so the HUD never shows keys that do something else.
app.get('/api/director/:id/slots',(req,res)=>{
  if(!exists.get(req.params.id)) return res.sendStatus(404);
  return res.json(fixedSlots(req.params.id));
});
/** Recording of the raw game data, for real test data and to play a match again. */
app.get('/api/director/:id/recording',(req,res)=>res.set('Cache-Control','no-store').json(recordingStatus(req.params.id)));
app.put('/api/director/:id/recording',async(req,res)=>{
  const id=req.params.id;
  if(!exists.get(id)) return res.sendStatus(404);
  if(typeof req.body?.on!=='boolean') return res.sendStatus(400);
  if(id===playback.id) return res.status(409).json({error:'This match is played from a recording already.'});
  try{res.json(req.body.on?startRecording(id):await stopRecording(id));}
  catch(error){console.error('Recording',error);res.status(500).json({error:'Could not write the recording.'});}
});
/** The Director tells what OBS does, because only the PC with OBS can ask it. */
app.put('/api/director/:id/obs',(req,res)=>{
  const {stream,record}=req.body||{};
  if(!exists.get(req.params.id)) return res.sendStatus(404);
  if(typeof stream!=='boolean'||typeof record!=='boolean') return res.sendStatus(400);
  reportObs(req.params.id,stream,record);
  return res.sendStatus(204);
});
app.get('/api/recordings',(_req,res)=>res.set('Cache-Control','no-store').json(listRecordings().map(r=>{
  const match=sourceOf(r.file);
  const name=match&&db.prepare('SELECT t1.name||\' vs \'||t2.name FROM matches m JOIN teams t1 ON t1.id=m.team1_id JOIN teams t2 ON t2.id=m.team2_id WHERE m.id=?').pluck().get(match);
  return {...r,name:name||null};
})));
/** The body is the file itself. */
app.put('/api/recordings/:file',async(req,res)=>{
  const file=recordingName(req.params.file);
  if(!file) return res.status(400).json({error:'Choose a recording. Its name ends in .jsonl.gz.'});
  try{
    const problem=await addRecording(file,req);
    if(problem==='exists') return res.status(409).json({error:'This recording is already here.'});
    if(problem) return res.status(400).json({error:'This file is not a recording of game data.'});
    return res.status(201).json({file});
  }catch(error){
    console.error('Adding a recording',error);
    return res.headersSent||req.destroyed?undefined:res.status(500).json({error:'The recording could not be saved. Check the free disk space.'});
  }
});
/** With the key, unlike the list: a recording is the whole game with every position, and no overlay needs it. */
app.post('/api/recordings/:file/download',(req,res)=>{
  const found=listRecordings().find(r=>r.file===req.params.file);
  if(!found) return res.status(404).json({error:'This recording is gone.'});
  if(found.recording) return res.status(409).json({error:'This recording is still running. Stop it first.'});
  return res.json(offerDownload(out=>out.download(path.join(recordingsDir,found.file),found.file,error=>{if(error&&!out.headersSent)out.sendStatus(404);})));
});
app.use('/api/downloads',downloadsRouter);
app.use('/api/backups',backupsRouter({live:()=>onAir({seen,held}),restart:()=>{stopRecordings().then(()=>process.exit(RESTART));}}));
app.delete('/api/recordings/:file',(req,res)=>{
  const found=listRecordings().find(r=>r.file===req.params.file);
  if(!found) return res.sendStatus(204);
  if(found.recording) return res.status(409).json({error:'This recording is still running. Stop it first.'});
  if(playback.file===found.file) return res.status(409).json({error:'This recording is being played. Stop the rehearsal first.'});
  try{fs.unlinkSync(path.join(recordingsDir,found.file));return res.sendStatus(204);}
  catch(error){console.error('Deleting a recording',error);return res.status(500).json({error:'The recording could not be deleted.'});}
});
/** Matches whose keys are on their way to CS2. */
const binding=new Set<string>();
const byKey=(slots:unknown)=>JSON.stringify(Object.entries(slots??{}).sort(([a],[b])=>a<b?-1:1));
app.put('/api/director/:id/slots',async(req,res)=>{
  const id=req.params.id;
  if(!exists.get(id)) return res.sendStatus(404);
  const {slots,port,was}=req.body||{};
  if(!slots||typeof slots!=='object'||!Number.isInteger(port)||port<1024||port>65535) return res.status(400).json({error:'Use a console port from 1024 to 65535.'});
  const entries=Object.entries(slots) as [string,number][];
  if(entries.some(([,k])=>!Number.isInteger(k)||k<0||k>9)||new Set(entries.map(([,k])=>k)).size!==entries.length)
    return res.status(400).json({error:'Use every key from 0 to 9 once at most.'});
  if(binding.has(id)||was!==undefined&&byKey(was)!==byKey(fixedSlots(id))) return res.status(409).json({error:'Somebody else just changed the keys. Check them and try again.'});
  const live=JSON.parse(latest.get(id)||'{}').allplayers||{};
  const names:Record<number,string>={};
  for(const [steam,k] of entries){
    const name=Object.keys(live).includes(steam)?live[steam].name:undefined;
    if(name===undefined) return res.status(409).json({error:'A chosen player is no longer in the game. Fill the keys again.'});
    if(!safeName(name)) return res.status(409).json({error:'The name '+name+' cannot be used in the CS2 console. Leave this player out or have the name changed.'});
    names[k]=name;
  }
  const station=stationForKeys(id,!entries.length);
  // Releasing always frees the HUD, even when CS2 is already closed.
  if(!entries.length) saveSlots(id,{});
  binding.add(id);
  try{await (station?stationConsole(station,port,names):sendConsole(port,keyCommands(names)));}
  catch{return res.status(502).json({error:entries.length?'CS2 did not answer. Start it with -netconport '+port+(station?' on the PC of '+station.name+' and keep the app open there':' on this PC')+'. Nothing was changed.'
    :'The HUD shows the normal keys again, but CS2 did not answer. Its number keys may still be changed.'});}
  finally{binding.delete(id);}
  if(entries.length) saveSlots(id,slots,station?.id,port);
  return res.sendStatus(204);
});
// The match behind the fixed OBS link.
let current:string|null=null;
app.get('/api/current',(_req,res)=>{
  current=pickCurrent(current,Date.now(),{seen,held,programs});
  res.set('Cache-Control','no-store').json({id:current});
});
app.get('/api/diagnostics/:id',(req,res)=>{
  const id=req.params.id;
  const last=seen.get(id);
  const differs=disagree.get(id);
  res.json({age:last===undefined?null:Date.now()-last,held:held.has(id),
    warning:rejected.get(id)??(differs&&last!==undefined&&last-differs.since>=SETTLED?differs.text:undefined),
    wrong:wrongNow(id),backup:backupError(),
    absent:missing.get(id)?.map(p=>({...p,for:Date.now()-p.since})),
    outputs:[...subscriptions].filter(([ws,key])=>key===id && roles.get(ws)==='output').length,
    fixed:[...subscriptions.keys()].filter(ws=>follows.has(ws)).length,station:stationOf(id)});
});
/** CS2 repeats its data every second. A map that is no longer sent is no longer played. */
const wrong=new Map<string,Wrong&{at:number}>();
const wrongNow=(id:string)=>{
  const last=wrong.get(id);
  return last&&Date.now()-last.at<10000?last:undefined;
};
app.post('/api/recovery/:id',async(req,res)=>{
  const id=req.params.id;
  if(!exists.get(id)) return res.sendStatus(404);
  const {action,mapId,a,b}=req.body;
  if(action==='resume'){
    held.delete(id);
    db.prepare('UPDATE production SET held=0 WHERE match_id=?').run(id);
    return res.sendStatus(204);
  }
  if(action==='playInstead'){
    const now=wrongNow(id);
    if(now?.kind!=='other'||now.map!==req.body.map) return res.status(409).json({error:'CS2 no longer sends this map.'});
    try{playInstead(id,now.map);}catch(e){return res.status(409).json({error:(e as Error).message});}
    wrong.delete(id);rejected.delete(id);
    return res.sendStatus(204);
  }
  if(!['reset','restore','reopen'].includes(action) || req.body.confirm!==id) return res.sendStatus(400);
  await backup(db,'recovery');
  if(!exists.get(id)) return res.sendStatus(404);
  if(action==='reopen'){
    try{reopen(id,mapId);}catch(e){return res.status(409).json({error:(e as Error).message});}
    drop(id);
    publish(id,JSON.stringify({reset:true,director:outgoing(id)}));
    return res.sendStatus(204);
  }
  try{recover(id,action,mapId,a,b);}catch{return res.status(409).json({error:'Check scores and select the most recent played map.'});}
  held.add(id);programs.delete(id);drop(id);
  publish(id,JSON.stringify({reset:true,director:outgoing(id)}));
  return res.sendStatus(204);
});
/** Forgets the game data of a match. */
function drop(id:string) {
  lost.delete(id);latest.delete(id);forget(id);seen.delete(id);rejected.delete(id);wrong.delete(id);missing.delete(id);disagree.delete(id);places.delete(id);forgetAbsent(id);
}
const resultOf=(id:string)=>db.prepare(`SELECT status,
  (SELECT COUNT(*) FROM match_maps WHERE match_id=m.id AND winner_team=1) AS wins1,
  (SELECT COUNT(*) FROM match_maps WHERE match_id=m.id AND winner_team=2) AS wins2
  FROM matches m WHERE id=?`).get(id);
/** What the page showed for a map: `result` is null without one. `live` says it showed that CS2 plays it. */
type Shown={map_id:number;result:{winner:number|null;score1:number;score2:number}|null;live:boolean};
/** Why a result must not be saved over what CS2 or somebody else did meanwhile. Without `was` nothing is checked. */
function resultChanged(id:string,row:number,was?:Shown) {
  if(!was) return;
  const now=db.prepare('SELECT map_id,status,winner_team,team1_score,team2_score FROM match_maps WHERE id=? AND match_id=?').get(row,id) as
    {map_id:number;status:string;winner_team:number|null;team1_score:number;team2_score:number}|undefined;
  if(!now||now.map_id!==was.map_id) return 'Somebody else just changed this map in the veto.';
  const done=now.status==='completed',r=was.result;
  if(done!==!!r||done&&r&&(r.winner!==now.winner_team||r.score1!==now.team1_score||r.score2!==now.team2_score)) return 'The result of this map just changed. Check it and try again.';
  if(now.status==='live'&&!was.live) return 'CS2 is playing this map by now. Check it and try again.';
}
app.put('/api/matches/:id/maps/:mapId/result',(req,res)=>{
  const id=req.params.id;
  if(!exists.get(id)) return res.sendStatus(404);
  const {winner,score1=0,score2=0,was}=req.body||{};
  if(![1,2,null].includes(winner)||![score1,score2].every(n=>Number.isInteger(n)&&n>=0&&n<=999))
    return res.status(400).json({error:'Choose a winner and scores from 0 to 999.'});
  // Scenes and graphics name the team with more rounds as the winner.
  if(winner&&(winner===1?score1<score2:score2<score1)) return res.status(400).json({error:'The winner cannot have fewer rounds.'});
  const reason=resultChanged(id,Number(req.params.mapId),was);
  if(reason) return res.status(409).json({error:reason});
  let name:string;
  try{name=setResult(id,Number(req.params.mapId),winner,score1,score2);}catch(e){return res.status(409).json({error:(e as Error).message});}
  correct(id,name,winner?[score1,score2]:null);
  return res.json(db.prepare('SELECT status FROM matches WHERE id=?').get(id));
});
/** Moves the planned start of a match that is late. Outputs then count down to the new time. */
app.put('/api/matches/:id/start',(req,res)=>{
  const {minutes}=req.body||{};
  if(!Number.isInteger(minutes)||minutes<1||minutes>600) return res.status(400).json({error:'Use 1 to 600 minutes.'});
  const row=db.prepare('SELECT status FROM matches WHERE id=?').get(req.params.id) as {status:string}|undefined;
  if(!row) return res.sendStatus(404);
  if(row.status!=='upcoming') return res.status(409).json({error:'This match has already started.'});
  db.prepare("UPDATE matches SET match_date=datetime('now',?),updated_at=CURRENT_TIMESTAMP WHERE id=?").run('+'+minutes+' minutes',req.params.id);
  return res.sendStatus(204);
});
/** The last game data also holds the result, so the result scene shows what was set by hand. */
function correct(id:string,name:string,score:number[]|null) {
  const last=JSON.parse(latest.get(id)||'{}'),map=last.map,same=map?.name===name;
  // The map that was on before a restart may be over now.
  if(!map&&lost.has(id)) return publish(id,JSON.stringify({director:outgoing(id),sent:Date.now()}));
  if(!map||(!same&&map.phase!=='gameover')) return;
  if(same&&!score) {
    latest.delete(id);forget(id);seen.delete(id);
    db.prepare('DELETE FROM results WHERE match_id=?').run(id);
    return publish(id,JSON.stringify({reset:true,director:outgoing(id)}));
  }
  if(same&&score) {
    [map.team_ct.score,map.team_t.score]=last.team1Side==='T'?[score[1],score[0]]:score;
    // CS2 may still be playing, but for the show this map is over.
    if(map.phase!=='gameover') {map.phase='gameover';last.received=last.since=Date.now();}
  }
  const message=JSON.stringify({...last,result:resultOf(id)});
  db.prepare('INSERT OR REPLACE INTO results VALUES (?,?)').run(id,message);
  latest.set(id,message);
  publish(id,message);
}
function publish(id:string, message:string) {
  for (const [client, subscription] of subscriptions) {
    if (subscription === id && client.readyState === WebSocket.OPEN) client.send(message);
  }
}

app.post('/api/director/unlock', (_req,res) => res.sendStatus(204));

app.patch('/api/director/:id', (req,res) => {
  const id = req.params.id;
  if (!exists.get(id)) return res.sendStatus(404);
  const patch = req.body;
  if (!patch || !Object.keys(patch).length) return res.sendStatus(400);
  const map=JSON.parse(latest.get(id)||'{}').map;
  if(typeof patch.focus==='boolean' && map?.phase!=='live') return res.sendStatus(409);
  if(conflicts(programs.get(id)||initial,patch)||cardChanged(outgoing(id).card,patch.card)) return res.status(409).json({error:'Somebody else just changed this. Check it and try again.'});
  const next=changeProgram(programs.get(id)||initial,patch,map,outgoing(id).card);
  if(!next) return res.sendStatus(400);
  saveProgram(id,next);
  return res.json(outgoing(id));
});
function saveProgram(id:string,next:Program) {
  db.prepare('INSERT INTO production(match_id,program) VALUES (?,?) ON CONFLICT(match_id) DO UPDATE SET program=excluded.program')
    .run(id,JSON.stringify(next));
  programs.set(id,next);
  publish(id,JSON.stringify({director:outgoing(id),sent:Date.now()}));
}

function tokenFor(id: string) {
  db.prepare('INSERT OR IGNORE INTO gsi_tokens VALUES (?,?)').run(id, randomBytes(32).toString('hex'));
  return (db.prepare('SELECT token FROM gsi_tokens WHERE match_id=?').get(id) as {token:string}).token;
}
app.post('/api/gsi/token/:id', (req, res) => {
  const id = req.params.id;
  if (!exists.get(id)) return res.sendStatus(404);
  return res.set('Cache-Control', 'no-store').json({token:tokenFor(id)});
});
function sendConfig(req:Request, res:Response, token:string) {
  const server = req.body?.server;
  if (typeof server !== 'string' || !/^https?:\/\/[\w.:[\]-]+$/.test(server)) return res.status(400).json({error:'Invalid server address.'});
  return res.set('Cache-Control', 'no-store').type('text').send(gsiConfig(server + '/api/gsi', token));
}
app.post('/api/gsi/config/:id', (req, res) => {
  const id = req.params.id;
  return exists.get(id) ? sendConfig(req, res, tokenFor(id)) : res.sendStatus(404);
});
/** The match that gets the data sent with a token. */
const matchOf = (token:string) => (db.prepare('SELECT match_id FROM gsi_tokens WHERE token=? UNION ALL SELECT match_id FROM stations WHERE token=?').pluck().get(token,token) ?? null) as string|null;
/** Token and address of the config that is in CS2 on this PC, or undefined without one. */
function installedConfig(file:string) {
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
  return db.prepare(`SELECT a.name||' vs '||b.name FROM matches m JOIN teams a ON a.id=m.team1_id JOIN teams b ON b.id=m.team2_id
    WHERE m.id=? AND m.status='live'`).pluck().get(id) as string|undefined;
}
/** Writes a config into CS2 on the PC that runs this server. */
function installConfig(req:Request, res:Response, token:string) {
  const folder = findCs2();
  if (!folder) return res.status(404).json({error:'CS2 was not found on the server PC. Download the config, or set STEAM_PATH in ' + (desktop ? 'a file .env in the data folder, then quit and open the app.' : 'server/.env.')});
  const address = ['0.0.0.0','::','localhost','::1'].includes(host) ? (host === '::1' ? '[::1]' : '127.0.0.1') : host;
  const file = path.join(folder, configName);
  // Scripts send no `live` and are not asked.
  const loses = req.body?.live===false ? losesData(file, token) : undefined;
  if (loses) return res.status(409).json({live:true,error:`CS2 on this PC sends its data to the live match ${loses}. With the new config that match gets no more game data once CS2 restarts.`});
  try {
    fs.writeFileSync(file, gsiConfig('http://' + address + ':' + PORT + '/api/gsi', token));
    for (const [name, text] of Object.entries(hudConfigs)) fs.writeFileSync(path.join(folder, name), text);
  }
  catch { return res.status(500).json({error:'Could not write to ' + folder + '. Download the config instead.'}); }
  return res.json({folder});
}
/** Whether a config leads to this server, through any address of this PC. */
function leadsHere(uri:string) {
  if (!URL.canParse(uri)) return false;
  const {hostname,port} = new URL(uri), own = Object.values(os.networkInterfaces()).flatMap(list=>list ?? []).map(a=>a.address);
  return port===String(PORT) && ['localhost','127.0.0.1','[::1]',host,...own].includes(hostname);
}
/** What this PC needs for a show, for the setup check. It says whose config is installed, never its token or where it is. */
app.get('/api/setup', (_req, res) => {
  const folder = cs2Folder(), config = folder ? installedConfig(path.join(folder,configName)) : undefined;
  res.set('Cache-Control','no-store').json({cs2:!!folder,
    config:config ? {match:matchOf(config.token),station:stationByToken(config.token)?.name ?? null,here:leadsHere(config.uri)} : null,
    network:{open,port:PORT,reached:reached===undefined ? null : Date.now()-reached}});
});
app.post('/api/gsi/install/:id', (req, res) => {
  const id = req.params.id;
  return exists.get(id) ? installConfig(req, res, tokenFor(id)) : res.sendStatus(404);
});
/** The configs that hide and restore the HUD of CS2, for a PC this server cannot write to. */
app.get('/api/gsi/hud/:name', (req, res) => {
  const name = req.params.name;
  return Object.keys(hudConfigs).includes(name) ? res.attachment(name).type('text').send(hudConfigs[name]) : res.sendStatus(404);
});
app.use('/api/station-app', stationAppRouter(id=>onAir({seen,held}).some(m=>m.id===id)));
app.use('/api/stations', stationsRouter({config:sendConfig,install:installConfig,warning:id=>rejected.get(id),
  changed:(...ids)=>{for(const id of ids)if(id)publish(id,JSON.stringify({director:outgoing(id),sent:Date.now()}));}}));

app.post('/api/gsi', (req, res) => {
  const token = req.body?.auth?.token;
  if (typeof token !== 'string') return res.sendStatus(401);
  const match = db.prepare('SELECT match_id FROM gsi_tokens WHERE token=?').get(token) as {match_id:string} | undefined;
  const station = match ? undefined : stationByToken(token);
  if (!match && !station) return res.sendStatus(401);
  if (station) heard(station);
  const id = match?.match_id ?? station?.match_id;
  if (!id) return res.sendStatus(204);
  // The match that plays a recording takes no other data.
  if (id===playback.id) return res.sendStatus(204);
  recordPacket(id,req.body);
  return res.sendStatus(receive(id,req.body,station));
});
/** Takes a packet for a match and returns the status for CS2. `at` is the time in a recording. */
function receive(id:string,body:any,station?:ReturnType<typeof stationByToken>,at?:number) {
  if(held.has(id)) return 204;
  const map = body.map;
  if (!map) return 204;
  if (!validMap(map)) return 400;
  if (station && !accept(station,map)) return 204;
  const team1Side = applyMap(id, map, body.round?.phase);
  if (!team1Side) {
    if(map.phase!=='gameover') {
      const why=mismatch(id,map);
      if(why) wrong.set(id,{...why,at:Date.now()}); else wrong.delete(id);
      rejected.set(id,why?.text??'Ignored '+map.name+' / check map order, status and score');
    }
    return 204;
  }
  rejected.delete(id);
  wrong.delete(id);
  const seated = seat(id, body);
  missing.set(id,absent(id,map.name,map.phase,seated.allplayers));
  // Only a server that keeps the series counts maps. At the end of a map the two counts may briefly differ.
  const counted=map.phase==='gameover'?null:serverSeries(map,team1Side);
  const ours=counted?resultOf(id) as {wins1:number;wins2:number}|undefined:undefined;
  const received=Date.now(), known=seen.has(id);
  if(counted&&ours&&(counted[0]!==ours.wins1||counted[1]!==ours.wins2)){
    const text='CS2 counts the series '+counted.join('-')+', this match has '+ours.wins1+'-'+ours.wins2+'. Check the map results.';
    if(disagree.get(id)?.text!==text)disagree.set(id,{text,since:received});
  } else disagree.delete(id);
  seen.set(id,received);
  lost.delete(id);
  const began=since(id,body,received), inPlay=playing(body);
  // After a restart of the server the first packet says nothing about when the moment began.
  let program=programs.get(id);
  const place={stage:stageOf(body),map:map.name}, was=places.get(id);
  places.set(id,place);
  const settled=program && was ? settle(program,was,place) : null;
  program=settled??program;
  const freed=program && known && began===received && inPlay ? release(program) : null;
  if (freed||settled) saveProgram(id,freed??settled!);
  const final = map.phase === 'gameover';
  const previous = final && latest.has(id) ? JSON.parse(latest.get(id)!) : null;
  const allplayers = final && previous?.map?.name === map.name && !Object.keys(body.allplayers || {}).length
    ? previous.allplayers : seated.allplayers;
  const result = final ? resultOf(id) : undefined;
  const events=record(id,{...body,team1Side,allplayers},outgoing(id).card,at);
  // While a round is over its last numbers can still change. Otherwise one look per round is enough.
  const ended=final||body.round?.phase==='over';
  // The kill map and the replay are scenes for breaks, so a live round does not carry them.
  const numbers=map.phase==='warmup'?undefined:mapStats(id,map.name,[map.name,map.team_ct.score,map.team_t.score,ended&&received].join('/'));
  const message = JSON.stringify({ ...body, player:seated.player,coaches:seated.coaches,director:undefined,refresh:undefined,reset:undefined,sent:undefined,received,since:began,sponsored:inPlay?undefined:sponsored(id),series:map.phase==='warmup'?lineup(id):undefined,events, ...numbers, ...(body.round?.phase==='live'&&{kills:undefined,replay:undefined}), team1Side, allplayers, result, absent:missing.get(id)?.length?missing.get(id):undefined }, (key,value) =>
    key === 'auth' || key === 'token' ? undefined : value);
  if (final) db.prepare('INSERT OR REPLACE INTO results VALUES (?,?)').run(id,message);
  else if (latest.get(id)?.includes('"gameover"')) db.prepare('DELETE FROM results WHERE match_id=?').run(id);
  const before=latest.get(id);
  latest.set(id, message);
  publish(id,message);
  // The map is saved with its result by now. Every later packet repeats the end.
  if(final&&id!==playback.id&&JSON.parse(before||'{}').map?.phase!=='gameover') void backup(db,'map');
  return 200;
}
app.use('/api/playback',playbackRouter({
  receive:(id,body,at)=>receive(id,body,undefined,at),
  clear:id=>{
    held.delete(id);drop(id);
    db.prepare('UPDATE production SET held=0 WHERE match_id=?').run(id);
    db.prepare('DELETE FROM results WHERE match_id=?').run(id);
    publish(id,JSON.stringify({reset:true,director:outgoing(id)}));
  },
  windows:id=>[...subscriptions].filter(([client,match])=>match===id&&roles.get(client)==='director').length,
  close:(id,again)=>{
    held.delete(id);programs.delete(id);drop(id);
    for(const [client,match] of subscriptions)if(match===id)client.close(again?1012:1008,again?'Match replaced':'Match deleted');
  },
}));

app.get('/api/gsi/state/:id', (req, res) => {
  if (!exists.get(req.params.id)) return res.sendStatus(404);
  res.type('json').send(latest.get(req.params.id) || '{}');
});

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', instance: process.env.INSTANCE_ID, live: onAir({seen,held}).map(m=>m.name), clients: subscriptions.size, hasGameState: latest.size > 0 });
});

// The built client. In development Vite serves it, and an old build must not stand in for it.
const client = path.join(__dirname, '../../client/dist'), page = path.join(client, 'index.html');
if (__filename.endsWith('.js') && fs.existsSync(page)) {
  // The names of these files change with their content.
  app.use('/assets', express.static(path.join(client, 'assets'), { immutable: true, maxAge: '1y' }), (_req, res) => { res.sendStatus(404); });
  app.use(express.static(client, { index: false }));
  app.use((req, res, next) => {
    if (!['GET','HEAD'].includes(req.method) || /^\/(api|images|huds|health|feed)(\/|$)/.test(req.path) || !req.accepts('html')) return next();
    // Configs for CS2 need this port, also when the page came through another one.
    const html = fs.readFileSync(page, 'utf8').replace('<head>', `<head><meta name="server-port" content="${PORT}">${desktop ? '<meta name="desktop-app">' : ''}`);
    res.set('Cache-Control', 'no-cache').type('html').send(html);
  });
}

function listen(port: number, failed: (error: Error) => void) {
  const http = app.listen(port, host, (error?: Error) => error ? failed(error) : console.log('Listening on', host, port));
  // An import can be many gigabytes from a slow PC. Node cuts every request off after five minutes.
  http.requestTimeout = 3600000;
  http.on('upgrade', (request, socket, head) => {
    if (request.url?.split('?')[0] !== '/feed') { socket.destroy(); return; }
    wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws, request));
  });
  return http;
}
export const server = listen(PORT, error => { console.error('The server could not start:', error.message); process.exit(1); });
server.once('listening', keepTaken);
// Stations look for this server, but only one that lets other PCs in can be used by them.
if (open) answerSearches(PORT);
if (CLIENT_PORT && CLIENT_PORT !== PORT) listen(CLIENT_PORT, error => console.warn('Old links on port', CLIENT_PORT, 'do not work:', error.message));
