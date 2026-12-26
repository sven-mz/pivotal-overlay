import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {Router} from 'express';
import {matchExists} from './database/matches';
import db from './database/schema';
import {applyMap,switched,validMap} from './matchEngine';
import {seat} from './cs2';
import {forget,record} from './production';
import {addRehearsal,rehearsal,rehearsalPackets,removeRehearsal} from './rehearsal';
import {listRecordings,playback,readRecording,recordingsDir,sourceOf} from './recorder';

/** Plays a recording in the Director without CS2. It runs in a copy of its match, so nothing of the real one changes.
    The copy is in no list, never on the fixed OBS link and gone after a stop or a restart of the server. */
type Body=Record<string,unknown>;
type GameMap=Parameters<typeof applyMap>[1];
type Row={id:number;map_id:number|null;status:string;team1_score:number;team2_score:number;winner_team:number|null};
/** Where playback can start: the buy time of a round or the first packet of a map. */
type Start={t:number;map:string;round:number;warmup:boolean;score:[number,number];status:string;rows:Row[];rounds:Set<string>};
type Session={/** Tells this rehearsal from the ones before and after it. */key:string;file:string;source:string;loading:boolean;error?:string;duration:number;starts:Start[];rounds:{map:string;n:number;data:string;track:Buffer|null}[];
  /** Position in the recording at the time `since`. */
  at:number;since:number;paused:boolean;ended:boolean;speed:number;run:number};
type Tools={
  /** Takes a packet like one from CS2. `at` is its time in the recording. */
  receive:(id:string,body:Body,at:number)=>unknown;
  /** Forgets the game data of the match and tells every window to start over. */
  clear:(id:string)=>void;
  /** The match is gone. With `again` another one takes its place, so its windows connect again. */
  close:(id:string,again?:boolean)=>void;
  /** How many Director windows have the match open. */
  windows:(id:string)=>number};

const id=playback.id;
const pause=(ms:number)=>new Promise<void>(next=>setTimeout(next,ms));
/** A match of the user, not the one that plays the recording. */
const ownMatch=(match:unknown)=>typeof match==='string'&&match!==id&&matchExists(match);
const remove=()=>{db.prepare('DELETE FROM matches WHERE id=?').run(id);removeRehearsal();};
const position=(s:Session)=>Math.min(s.duration,s.paused||s.ended?s.at:s.at+(Date.now()-s.since)*s.speed);

const copyMatch=db.transaction((source:string)=>{
  remove();
  if(source===rehearsal)return addRehearsal(id);
  db.prepare(`INSERT INTO matches(id,team1_id,team2_id,tournament_id,decides_event,format,match_date,rules_rounds,rules_overtime)
    SELECT ?,team1_id,team2_id,tournament_id,decides_event,format,match_date,rules_rounds,rules_overtime FROM matches WHERE id=?`).run(id,source);
});
/** The veto of the real match. Maps played before the recorded one keep their results. False when `first` is not in it. */
const copyMaps=db.transaction((source:string,first:string)=>{
  const rows=db.prepare(`SELECT mm.id,mm.status,mm.veto_type,c.name FROM match_maps mm LEFT JOIN cs2_maps c ON c.id=mm.map_id
    WHERE match_id=? ORDER BY map_number IS NULL,map_number,veto_number`).all(source) as {id:number;status:string;veto_type:string|null;name:string|null}[];
  const at=rows.findIndex(r=>r.name===first&&r.veto_type!=='ban');
  if(at<0)return false;
  rows.forEach((r,i)=>{
    const kept=i<at&&r.status==='completed'&&r.veto_type!=='ban';
    db.prepare(`INSERT INTO match_maps(match_id,map_id,map_number,veto_number,veto_type,veto_team,team1_started_as,status,team1_score,team2_score,winner_team)
      SELECT ?,map_id,map_number,veto_number,veto_type,veto_team,team1_started_as,${kept?'status,team1_score,team2_score,winner_team':"'upcoming',0,0,NULL"}
      FROM match_maps WHERE id=?`).run(id,r.id);
    if(kept)db.prepare('INSERT OR IGNORE INTO rounds SELECT ?,map,n,data FROM rounds WHERE match_id=? AND map=?').run(id,source,r.name);
    if(kept)db.prepare('INSERT OR IGNORE INTO tracks SELECT ?,map,n,data FROM tracks WHERE match_id=? AND map=?').run(id,source,r.name);
  });
  return true;
});
/** Without a fitting veto the maps are taken from the recording. Known players show which side team 1 is on. */
function addMap(map:GameMap,players:unknown){
  const known=db.prepare(`SELECT p.team_id=m.team1_id FROM players p JOIN matches m ON m.id=? AND p.team_id IN (m.team1_id,m.team2_id) WHERE p.steam_id=?`).pluck();
  let ct=0;
  for(const [steam,p] of Object.entries((players??{}) as Record<string,{team?:string}|null>)){
    const first=known.get(id,steam) as number|undefined;
    if(first!==undefined&&(p?.team==='CT'||p?.team==='T'))ct+=(p.team==='CT')===!!first?1:-1;
  }
  const side=(ct>=0)!==switched(map.round,24,3)?'CT':'T';
  db.prepare('INSERT OR IGNORE INTO cs2_maps(name,display_name,in_active_pool) VALUES (?,?,0)').run(map.name,map.name.replace(/^de_/,''));
  const n=1+(db.prepare('SELECT COUNT(*) FROM match_maps WHERE match_id=?').pluck().get(id) as number);
  db.prepare(`INSERT INTO match_maps(match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
    VALUES (?,(SELECT id FROM cs2_maps WHERE name=?),?,?,'pick',?)`).run(id,map.name,n,n,side);
}

export function playbackRouter({receive,clear,close,windows}:Tools){
  // One that a restart of the server left behind.
  remove();
  let session:Session|undefined;
  const router=Router();

  const packets=(s:Session,from=0)=>s.file===rehearsal?rehearsalPackets(from):readRecording(path.join(recordingsDir,s.file),from);
  function stop(){
    session=undefined;playback.source=playback.file=null;
    remove();close(id);
  }

  /** Goes through the whole recording once, without showing it, and notes how the match stands at the start of every round. */
  async function scan(s:Session,veto:boolean){
    copyMatch(s.source);
    forget(id);
    s.starts=[];
    let ready=false;
    const seen=new Set<string>();
    const take=({t,body}:{t:number;body:Body})=>{
      s.duration=t;
      const map=body.map as GameMap,round=body.round as {phase?:string}|undefined;
      if(!map||!validMap(map))return;
      if(veto&&!ready&&!(ready=s.file===rehearsal||copyMaps(s.source,map.name)))return;
      if(!veto&&map.phase!=='warmup'&&map.phase!=='gameover'&&!seen.has(map.name))addMap(map,body.allplayers);
      if(!veto&&map.phase!=='warmup')seen.add(map.name);
      const side=applyMap(id,map,round?.phase);
      if(!side)return;
      record(id,{...body,team1Side:side,allplayers:seat(id,body as Parameters<typeof seat>[1]).allplayers} as unknown as Parameters<typeof record>[1],undefined,t);
      const warmup=map.phase==='warmup',key=map.name+'/'+(warmup?'warmup':map.round);
      if(map.phase==='gameover'||s.starts.some(v=>v.map+'/'+(v.warmup?'warmup':v.round)===key))return;
      if(!warmup&&round?.phase!=='freezetime'&&s.starts.some(v=>v.map===map.name&&!v.warmup))return;
      const {ct,t:tt}={ct:map.team_ct.score,t:map.team_t.score};
      s.starts.push({t,map:map.name,round:map.round,warmup,score:side==='CT'?[ct,tt]:[tt,ct],
        status:db.prepare('SELECT status FROM matches WHERE id=?').pluck().get(id) as string,
        rows:db.prepare('SELECT id,map_id,status,team1_score,team2_score,winner_team FROM match_maps WHERE match_id=?').all(id) as Row[],
        rounds:new Set(db.prepare("SELECT map||'/'||n FROM rounds WHERE match_id=?").pluck().all(id) as string[])});
    };
    // In groups, so a long recording does not write to the disk for every packet and other matches keep running.
    let group:{t:number;body:Body}[]=[];
    const flush=db.transaction(()=>{for(const p of group)take(p);group=[];});
    for await(const p of packets(s)){
      if(session!==s)return;
      if(group.push(p)>=50){flush();await new Promise(next=>setImmediate(next));}
    }
    if(session===s)flush();
  }
  async function load(s:Session){
    try{
      await scan(s,true);
      if(session===s&&!s.starts.length)await scan(s,false);
      if(session!==s)return;
      if(!s.starts.length)throw Error('There is no game in this recording.');
      s.rounds=db.prepare('SELECT r.map,r.n,r.data,t.data AS track FROM rounds r LEFT JOIN tracks t USING(match_id,map,n) WHERE r.match_id=? ORDER BY r.rowid').all(id) as Session['rounds'];
      s.loading=false;
      start(s,0);
    }catch(error){fail(s,error);}
  }
  function fail(s:Session,error:unknown){
    if(session!==s)return;
    console.error('Playback',s.file,error);
    s.run++;s.loading=false;s.paused=true;playback.file=null;
    s.error='The recording cannot be played: '+(error instanceof Error?error.message:'unknown error');
    remove();close(id);
  }
  /** Puts the match back to the start of a round and plays on from there. */
  const rewind=db.transaction((s:Session,{status,rows,rounds}:Start)=>{
    db.prepare('UPDATE matches SET status=? WHERE id=?').run(status,id);
    for(const r of rows)db.prepare('UPDATE match_maps SET map_id=?,status=?,team1_score=?,team2_score=?,winner_team=? WHERE id=?')
      .run(r.map_id,r.status,r.team1_score,r.team2_score,r.winner_team,r.id);
    // Maps that a later part of the recording added.
    const later=db.prepare('SELECT id FROM match_maps WHERE match_id=?').pluck().all(id) as number[];
    for(const row of later)if(!rows.some(r=>r.id===row))db.prepare("UPDATE match_maps SET status='upcoming',team1_score=0,team2_score=0,winner_team=NULL WHERE id=?").run(row);
    db.prepare('DELETE FROM rounds WHERE match_id=?').run(id);
    for(const r of s.rounds)if(rounds.has(r.map+'/'+r.n)){
      db.prepare('INSERT INTO rounds VALUES (?,?,?,?)').run(id,r.map,r.n,r.data);
      if(r.track)db.prepare('INSERT INTO tracks VALUES (?,?,?,?)').run(id,r.map,r.n,r.track);
    }
  });
  function start(s:Session,index:number){
    const from=s.starts[index];
    rewind(s,from);
    clear(id);
    Object.assign(s,{at:from.t,since:Date.now(),ended:false,run:s.run+1});
    play(s,from.t,s.run).catch(error=>fail(s,error));
  }
  async function play(s:Session,from:number,run:number){
    const active=()=>session===s&&s.run===run;
    let last:{t:number;body:Body}|undefined,sent=0;
    const send=()=>{if(last){receive(id,last.body,last.t);sent=Date.now();}};
    /** CS2 repeats its state every second, also in a pause. A recording leaves that out. */
    const beat=()=>{
      if(!active())return;
      if(Date.now()-sent>=1000)send();
    };
    for await(const p of packets(s,from)){
      if(!active())return;
      // Reading up to a late round takes a moment, which must not be skipped.
      if(!last)s.since=Date.now();
      else while(active()){
        const left=p.t-position(s);
        if(left<=0)break;
        await pause(s.paused?100:Math.min(100,left/s.speed));
        beat();
      }
      if(!active())return;
      last=p;send();
    }
    if(!active())return;
    Object.assign(s,{at:s.duration,ended:true,paused:true});
    while(active()){await pause(200);if(active())beat();}
  }

  function begin(file:string,source:string){
    if(session)close(id,true);
    playback.source=source;playback.file=file;
    session={key:randomUUID(),file,source,loading:true,duration:0,starts:[],rounds:[],at:0,since:0,paused:false,ended:false,speed:1,run:0};
    void load(session);
  }

  const view=()=>!session?{state:'idle'}:{state:session.error?'failed':session.loading?'loading':'ready',key:session.key,windows:windows(id),error:session.error,file:session.file,invented:session.file===rehearsal,
    position:position(session),duration:session.duration,paused:session.paused,ended:session.ended,speed:session.speed,
    rounds:session.loading?[]:session.starts.map(({t,map,round,warmup,score})=>({t,map,round,warmup,score}))};
  router.get('/',(_req,res)=>res.set('Cache-Control','no-store').json(view()));
  /** Everybody shares one rehearsal, so a command names the one it means. Without `key` it means whatever runs. */
  const other=(key:unknown)=>!!session&&key!==undefined&&key!==session.key;
  const replaced={error:'Somebody else just started another rehearsal.'};
  router.post('/',(req,res)=>{
    const {file,match,replace}=req.body??{};
    // A running one ends only when the operator has seen it and agreed.
    const busy=()=>!!session&&!session.error&&replace!==session.key&&!!res.status(409).json({error:'A rehearsal is already running.',running:true});
    if(file===rehearsal){
      if(busy())return;
      begin(rehearsal,rehearsal);
      return res.status(202).json(view());
    }
    const found=listRecordings().find(r=>r.file===file);
    if(!found)return res.status(404).json({error:'This recording no longer exists.'});
    if(found.recording)return res.status(409).json({error:'This recording is still running. Stop it first.'});
    const source=match||sourceOf(found.file);
    if(!ownMatch(source))return res.status(409).json({error:'The match of this recording no longer exists. Choose a match for the teams.'});
    if(busy())return;
    begin(found.file,source);
    return res.status(202).json(view());
  });
  router.patch('/',(req,res)=>{
    const s=session,{paused,speed,round,key}=req.body??{};
    if(other(key))return res.status(409).json(replaced);
    if(!s||s.loading||s.error)return res.status(409).json({error:'No recording is being played.'});
    if((paused!==undefined&&typeof paused!=='boolean')||(speed!==undefined&&![1,2,4].includes(speed))||
      (round!==undefined&&!s.starts[Number.isInteger(round)?round:-1]))return res.sendStatus(400);
    s.at=position(s);s.since=Date.now();
    if(speed!==undefined)s.speed=speed;
    if(paused!==undefined)s.paused=paused;
    if(round!==undefined){
      // A jump after the end plays on, like one in the middle.
      if(s.ended&&paused===undefined)s.paused=false;
      start(s,round);
    }
    // Play at the end starts over.
    else if(s.ended){
      if(paused===false)start(s,0);
      else s.paused=true;
    }
    return res.json(view());
  });
  router.delete('/',(req,res)=>{
    if(other(req.query.key))return res.status(409).json(replaced);
    stop();
    return res.sendStatus(204);
  });
  return router;
}
