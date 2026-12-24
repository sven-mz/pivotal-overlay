import {Router} from 'express';
import db from './database/schema';
import {listRecordings,sourceOf} from './recorder';
import {matchDate} from './routes/matches';

/** A broadcast with one or more matches. It is planned until `started_at` is set, and over once `ended_at` is. */
type Stream={id:number;name:string;start_at:string|null;started_at:string|null;ended_at:string|null};
type Obs={stream:boolean;record:boolean;at:number};

export function installStreams() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS streams (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, start_at DATETIME, started_at DATETIME, ended_at DATETIME);
    CREATE TABLE IF NOT EXISTS stream_matches (
      match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
      stream_id INTEGER NOT NULL REFERENCES streams(id) ON DELETE CASCADE, position INTEGER NOT NULL);
    CREATE TRIGGER IF NOT EXISTS streams_start AFTER UPDATE OF status ON matches WHEN NEW.status='live' AND OLD.status<>'live'
      BEGIN UPDATE streams SET started_at=CURRENT_TIMESTAMP
        WHERE started_at IS NULL AND ended_at IS NULL AND id=(SELECT stream_id FROM stream_matches WHERE match_id=NEW.id); END`);
}

/** What the Director last heard from OBS, by stream. It reports every few seconds, but a browser slows down a tab
    in the background to once a minute. An older report counts for nothing. */
const reports=new Map<number,Obs>();
const FRESH=75000;
/** OBS that starts streaming this long before the planned start, or later, starts the stream. Earlier it is a test. */
const EARLY="'+3 hours'",LATE="'-12 hours'";

export function reportObs(match:string,stream:boolean,record:boolean,now=Date.now()) {
  const id=db.prepare('SELECT stream_id FROM stream_matches WHERE match_id=?').pluck().get(match) as number|undefined;
  if(id===undefined)return;
  const last=reports.get(id),before=last&&now-last.at<FRESH?last.stream:undefined;
  reports.set(id,{stream,record,at:now});
  if(stream&&!before)db.prepare(`UPDATE streams SET started_at=CURRENT_TIMESTAMP WHERE id=? AND started_at IS NULL AND ended_at IS NULL
    AND start_at BETWEEN datetime('now',${LATE}) AND datetime('now',${EARLY})`).run(id);
  // OBS going off air ends the stream only once nothing is left to play. Before that it may be a dropped connection.
  else if(!stream&&before)db.prepare(`UPDATE streams SET ended_at=CURRENT_TIMESTAMP WHERE id=? AND started_at IS NOT NULL AND ended_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM stream_matches s JOIN matches m ON m.id=s.match_id WHERE s.stream_id=streams.id AND m.status<>'completed')`).run(id);
}

const matchesOf=(id:number)=>db.prepare('SELECT match_id FROM stream_matches WHERE stream_id=? ORDER BY position').pluck().all(id) as string[];
const find=(id:unknown)=>db.prepare('SELECT * FROM streams WHERE id=?').get(Number(id)) as Stream|undefined;
function view(stream:Stream,recorded=new Set(listRecordings().map(r=>sourceOf(r.file)))) {
  const matches=matchesOf(stream.id),report=reports.get(stream.id);
  return {...stream,status:stream.ended_at?'over':stream.started_at?'live':'planned',matches,recorded:matches.filter(id=>recorded.has(id)).length,
    obs:report&&Date.now()-report.at<FRESH?{stream:report.stream,record:report.record}:null};
}

class Refused extends Error {constructor(readonly code:number,message:string){super(message);}}
/** Checks what was sent and saves it. Returns the ID of the stream. */
const save=db.transaction((id:number|null,body:Record<string,unknown>)=>{
  const name=typeof body.name==='string'?body.name.trim():'';
  if(!name||name.length>80)throw new Refused(400,'Enter a name of up to 80 characters.');
  const start=matchDate(body.start_at);
  if(start===undefined)throw new Refused(400,'Invalid start.');
  const matches=body.matches;
  if(!Array.isArray(matches)||matches.some(m=>typeof m!=='string')||new Set(matches).size!==matches.length)throw new Refused(400,'Choose every match once.');
  for(const match of matches){
    if(!db.prepare('SELECT 1 FROM matches WHERE id=?').get(match))throw new Refused(404,'A chosen match no longer exists.');
    const other=db.prepare('SELECT s.name FROM stream_matches m JOIN streams s ON s.id=m.stream_id WHERE m.match_id=? AND s.id IS NOT ?').pluck().get(match,id);
    if(other)throw new Refused(409,'A chosen match is already in '+other+'. Remove it there first.');
  }
  if(id===null)id=Number(db.prepare('INSERT INTO streams(name,start_at) VALUES (?,?)').run(name,start).lastInsertRowid);
  else db.prepare('UPDATE streams SET name=?,start_at=? WHERE id=?').run(name,start,id);
  const before=new Set(matchesOf(id));
  db.prepare('DELETE FROM stream_matches WHERE stream_id=?').run(id);
  matches.forEach((match,i)=>db.prepare('INSERT INTO stream_matches VALUES (?,?,?)').run(match,id,i));
  // A match that is live already will not go live again, so putting it into the stream starts it.
  const added=matches.filter(m=>!before.has(m));
  if(added.some(m=>db.prepare("SELECT 1 FROM matches WHERE id=? AND status='live'").get(m)))
    db.prepare('UPDATE streams SET started_at=CURRENT_TIMESTAMP WHERE id=? AND started_at IS NULL AND ended_at IS NULL').run(id);
  return id;
});
const states:Record<string,string>={
  planned:'started_at=NULL,ended_at=NULL',
  live:'started_at=coalesce(started_at,CURRENT_TIMESTAMP),ended_at=NULL',
  over:'ended_at=coalesce(ended_at,CURRENT_TIMESTAMP)',
};
const known=(status:unknown)=>typeof status==='string'&&Object.keys(states).includes(status);
const setStatus=(id:number,status:string)=>db.prepare('UPDATE streams SET '+states[status]+' WHERE id=?').run(id);

const router=Router();
router.get('/',(_req,res)=>{
  const recorded=new Set(listRecordings().map(r=>sourceOf(r.file)));
  res.set('Cache-Control','no-store').json((db.prepare('SELECT * FROM streams ORDER BY id').all() as Stream[]).map(s=>view(s,recorded)));
});
router.get('/:id',(req,res)=>{
  const stream=find(req.params.id);
  return stream?res.set('Cache-Control','no-store').json(view(stream)):res.sendStatus(404);
});
router.post('/',(req,res)=>{
  try{return res.status(201).json(view(find(save(null,req.body||{}))!));}
  catch(e){if(e instanceof Refused)return res.status(e.code).json({error:e.message});throw e;}
});
router.put('/:id',(req,res)=>{
  const stream=find(req.params.id);
  if(!stream)return res.sendStatus(404);
  // The status changes on its own, so a form only sends it when it was changed by hand.
  const status=req.body?.status;
  if(status!==undefined&&!known(status))return res.status(400).json({error:'Status must be planned, live or over.'});
  try{save(stream.id,req.body||{});if(status!==undefined)setStatus(stream.id,status);return res.json(view(find(stream.id)!));}
  catch(e){if(e instanceof Refused)return res.status(e.code).json({error:e.message});throw e;}
});
/** Sets by hand whether a stream is planned, on air or over. */
router.patch('/:id',(req,res)=>{
  const stream=find(req.params.id),status=req.body?.status;
  if(!stream)return res.sendStatus(404);
  if(!known(status))return res.status(400).json({error:'Status must be planned, live or over.'});
  setStatus(stream.id,status);
  return res.json(view(find(stream.id)!));
});
router.delete('/:id',(req,res)=>{
  db.prepare('DELETE FROM streams WHERE id=?').run(Number(req.params.id));
  reports.delete(Number(req.params.id));
  res.sendStatus(204);
});
export default router;
