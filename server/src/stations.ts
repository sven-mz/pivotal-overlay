import {randomBytes} from 'node:crypto';
import {Router,type Request,type Response} from 'express';
import db from './database/schema';
import {cardChanged,changeCard,changeRules,removes,rulesChanged,standardCard,type Card,type Rules} from './production';

/** A production place. Its OBS link and CS2 config never change, only the match on it does. */
type Station={id:number;name:string;match_id:string|null;waiting:number;token:string;card:string|null;rules:string|null};

export function installStations() {
  db.exec(`CREATE TABLE IF NOT EXISTS stations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
    match_id TEXT UNIQUE REFERENCES matches(id) ON DELETE SET NULL, waiting INTEGER NOT NULL DEFAULT 0, card TEXT, rules TEXT)`);
  const columns=(db.pragma('table_info(stations)') as {name:string}[]).map(c=>c.name);
  for(const column of ['card','rules'])if(!columns.includes(column))db.exec(`ALTER TABLE stations ADD COLUMN ${column} TEXT`);
  // CS2 can still be on the server of a deleted match, so the next match waits as after any other change.
  db.exec(`CREATE TRIGGER IF NOT EXISTS stations_wait BEFORE DELETE ON matches
    BEGIN UPDATE stations SET waiting=1 WHERE match_id=OLD.id; END`);
}
const find=(id:unknown)=>db.prepare('SELECT * FROM stations WHERE id=?').get(Number(id)) as Station|undefined;
export const stationByToken=(token:string)=>db.prepare('SELECT * FROM stations WHERE token=?').get(token) as Station|undefined;

const settings=({card,rules}:Pick<Station,'card'|'rules'>)=>({card:card?JSON.parse(card) as Card:null,rules:rules?JSON.parse(rules) as Rules:null});
/** What the station of a match sets for every match on it: player card limits and automation rules. */
export function stationSettings(match:string) {
  const row=db.prepare('SELECT name,card,rules FROM stations WHERE match_id=? AND (card IS NOT NULL OR rules IS NOT NULL)').get(match) as Station|undefined;
  return row&&{name:row.name,...settings(row)};
}

const arrived=new Map<number,number>();
/** Whether game data of a station counts for its match. After a change of match CS2 can still be on the old server,
    and that score must not end the new match. So the data counts again once a map starts from zero. */
export function accept(station:Station,map:{phase:string;round:number;team_ct:{score:number};team_t:{score:number}}) {
  if(!station.waiting)return true;
  if(map.phase==='gameover'||map.round||map.team_ct.score||map.team_t.score)return false;
  db.prepare('UPDATE stations SET waiting=0 WHERE id=?').run(station.id);
  return true;
}
export const heard=(station:Station)=>arrived.set(station.id,Date.now());

/** The station of a match, and how long ago its CS2 sent something, also from the menu. */
export function stationOf(match:string) {
  const row=db.prepare('SELECT id,name FROM stations WHERE match_id=?').get(match) as Pick<Station,'id'|'name'>|undefined;
  return row&&{name:row.name,age:arrived.has(row.id)?Date.now()-arrived.get(row.id)!:null};
}

type Tools={config:(req:Request,res:Response,token:string)=>unknown;install:(req:Request,res:Response,token:string)=>unknown;warning:(match:string)=>string|undefined;
  /** What a station gives to these matches may have changed. */
  changed:(...matches:(string|null)[])=>void};
export function stationsRouter({config,install,warning,changed:tell}:Tools) {
  const router=Router();
  // Readable without a key, so the token never goes out here.
  const view=({id,name,match_id,waiting,card,rules}:Station)=>({id,name,match_id,waiting:!!waiting,...settings({card,rules}),
    age:arrived.has(id)?Date.now()-arrived.get(id)!:null,warning:match_id?warning(match_id):undefined});
  const named=(name:unknown)=>typeof name==='string'&&name.trim().length>0&&name.trim().length<=40?name.trim():undefined;
  router.get('/',(_req,res)=>{
    res.set('Cache-Control','no-store').json((db.prepare('SELECT * FROM stations ORDER BY id').all() as Station[]).map(view));
  });
  router.get('/:id',(req,res)=>{
    const station=find(req.params.id);
    if(!station)return res.sendStatus(404);
    return res.set('Cache-Control','no-store').json(view(station));
  });
  /** The first "Station 1", "Station 2" and so on that is not taken. */
  const free=()=>{
    const taken=new Set(db.prepare('SELECT name FROM stations').pluck().all());
    let n=taken.size+1;
    while(taken.has('Station '+n))n++;
    return 'Station '+n;
  };
  const teams=db.prepare("SELECT t1.name||' vs '||t2.name FROM matches m JOIN teams t1 ON t1.id=m.team1_id JOIN teams t2 ON t2.id=m.team2_id WHERE m.id=? AND m.status='live'").pluck();
  /** Why the match must not leave the station yet, for an operator who has not seen that it is live. */
  const leaves=(match:string|null)=>{
    const live=match&&teams.get(match);
    return live?{error:live+' is live on this station by now. Check it and choose again.',live:true}:undefined;
  };
  const moved={error:'Somebody else just changed the match on this station. Check it and try again.'};
  router.post('/',(req,res)=>{
    const name=req.body?.name===undefined?free():named(req.body.name);
    if(!name)return res.status(400).json({error:'Enter a name of up to 40 characters.'});
    const {lastInsertRowid}=db.prepare('INSERT INTO stations(name,token) VALUES (?,?)').run(name,randomBytes(32).toString('hex'));
    return res.status(201).json(view(find(lastInsertRowid)!));
  });
  router.patch('/:id',(req,res)=>{
    const station=find(req.params.id);
    if(!station)return res.sendStatus(404);
    // `was` holds what the page showed, so a change somebody else just made is not lost. `live` says the operator knows the match is live.
    const body=req.body||{},{was={},live}=body;
    if(was===null||typeof was!=='object')return res.sendStatus(400);
    const name='name' in body?named(body.name):station.name;
    if(!name)return res.status(400).json({error:'Enter a name of up to 40 characters.'});
    if('name' in was&&was.name!==station.name)return res.status(409).json({error:'Somebody else just renamed this station to '+station.name+'.'});
    if('match_id' in was&&was.match_id!==station.match_id)return res.status(409).json(moved);
    const match='match_id' in body?body.match_id:station.match_id;
    if(match!==null&&typeof match!=='string')return res.status(400).json({error:'Choose a match.'});
    const changed=match!==station.match_id;
    if(changed&&match){
      const row=db.prepare('SELECT status FROM matches WHERE id=?').get(match) as {status:string}|undefined;
      if(!row)return res.status(404).json({error:'This match no longer exists.'});
      if(row.status==='completed')return res.status(409).json({error:'This match is already over.'});
      const other=db.prepare('SELECT name FROM stations WHERE match_id=? AND id<>?').pluck().get(match,station.id);
      if(other)return res.status(409).json({error:'This match is already on '+other+'. Free it there first.'});
    }
    if(changed&&'match_id' in was&&live!==true){
      const reason=leaves(station.match_id);
      if(reason)return res.status(409).json(reason);
    }
    const old=settings(station);
    if(cardChanged(old.card??standardCard,body.card))return res.status(409).json({error:'Somebody else just changed these limits. Check them and save again.'});
    const card=!('card' in body)?old.card:removes(body.card)?null:changeCard(old.card??standardCard,body.card);
    if(!card&&'card' in body&&!removes(body.card))return res.status(400).json({error:'Check the player card limits.'});
    if(rulesChanged(old.rules??{},body.rules))return res.status(409).json({error:'Somebody else just changed this rule. Check it and save again.'});
    const rules=!('rules' in body)?old.rules??{}:body.rules===null?{}:changeRules(old.rules??{},body.rules);
    if(!rules)return res.status(400).json({error:'Check the automation rule.'});
    const kept=Object.keys(rules).length?JSON.stringify(rules):null;
    // `waiting:false` is the answer of an operator who put the match on late, with its game already running.
    const waiting=body.waiting===false?0:changed&&station.match_id?1:station.waiting;
    db.prepare('UPDATE stations SET name=?,match_id=?,waiting=?,card=?,rules=? WHERE id=?').run(name,match,waiting,card&&JSON.stringify(card),kept,station.id);
    if(card||kept||old.card||old.rules)tell(...new Set([station.match_id,match]));
    return res.json(view(find(station.id)!));
  });
  router.delete('/:id',(req,res)=>{
    const station=find(req.params.id),{match,live}=req.query;
    // The page sends the match it showed, empty for none.
    if(station&&match!==undefined){
      if(match!==(station.match_id??''))return res.status(409).json(moved);
      const reason=live===undefined?leaves(station.match_id):undefined;
      if(reason)return res.status(409).json({...reason,error:reason.error.replace('choose','delete')});
    }
    db.prepare('DELETE FROM stations WHERE id=?').run(Number(req.params.id));
    if(station?.card||station?.rules)tell(station.match_id);
    arrived.delete(Number(req.params.id));
    return res.sendStatus(204);
  });
  router.post('/:id/config',(req,res)=>{
    const station=find(req.params.id);
    return station?config(req,res,station.token):res.sendStatus(404);
  });
  router.post('/:id/install',(req,res)=>{
    const station=find(req.params.id);
    return station?install(req,res,station.token):res.sendStatus(404);
  });
  return router;
}
