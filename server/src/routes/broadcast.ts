import {Router} from 'express';
import db from '../database/schema';
import {changedError,changedSince,deleteError,goneError} from '../database/changed';
import {dropUploads,isImage} from '../database/uploads';
import {liveIn} from '../onAir';
import {scenes} from '../production';
import {eventStats,startsOf} from '../playerStats';
import {replay} from '../tracks';

const router=Router();
type Sponsor={name:string;screens:string;tournaments:string};
const sponsorOf=(id:unknown)=>db.prepare(`SELECT s.*,(SELECT json_group_array(tournament_id) FROM assignments WHERE sponsor_id=s.id) tournaments
  FROM sponsors s WHERE id=?`).get(id) as Sponsor|undefined;
/** The live matches that can show a sponsor, or null. */
const liveFor=(s:Sponsor)=>s.screens==='[]'?null:liveIn(JSON.parse(s.tournaments));
/** What saving takes off a live match, or undefined if nothing. */
function taken(row:Sponsor,screens:string[],events:number[]){
  const all=liveFor(row);
  if(!all)return;
  if(!screens.length)return `This sponsor is set up for a live match: ${all}. Without a scene its logo no longer shows there.`;
  const off=liveIn((JSON.parse(row.tournaments) as number[]).filter(t=>!events.includes(t)));
  if(off)return `This sponsor is set up for a live match: ${off}. Without the event its logo no longer shows there.`;
  if((JSON.parse(row.screens) as string[]).some(s=>!screens.includes(s)))
    return `This sponsor is set up for a live match: ${all}. Its logo no longer shows in the scenes you removed.`;
}
const logoOf=(id:unknown)=>db.prepare('SELECT logo FROM sponsors WHERE id=?').pluck().get(id);
router.get('/history/:id',(req,res)=>{
  const rows=db.prepare(`SELECT data,EXISTS(SELECT 1 FROM tracks t WHERE t.match_id=r.match_id AND t.map=r.map AND t.n=r.n) AS replay
    FROM rounds r WHERE match_id=? ORDER BY rowid`).all(req.params.id) as {data:string;replay:number}[];
  res.json(rows.map(r=>({...JSON.parse(r.data),replay:!!r.replay})));
});
router.get('/replay/:id/:map/:n',(req,res)=>{
  const round=replay(req.params.id,req.params.map,Number(req.params.n));
  return round?res.json(round):res.sendStatus(404);
});
router.get('/form/:id',(req,res)=>{res.json(eventStats(req.params.id));});
router.get('/starts/:id',(req,res)=>{
  const {map,players}=req.query;
  if(typeof map!=='string'||typeof players!=='string')return res.sendStatus(400);
  res.json(startsOf(req.params.id,map,players.split(',').slice(0,20)));
});
router.get('/calibration',(_req,res)=>res.json(db.prepare('SELECT * FROM calibration').all()));
router.put('/calibration/:id',(req,res)=>{
  const {zoom,x,y,mirror,delay}=req.body;
  if(![zoom,x,y,delay].every(Number.isFinite)||zoom<1||zoom>4||Math.abs(x)>100||Math.abs(y)>100||delay<0||delay>10000)
    return res.status(400).json({error:'These camera settings cannot be used.'});
  if(!db.prepare('SELECT 1 FROM players WHERE id=?').get(req.params.id)) return res.status(404).json(goneError('player'));
  // A camera that was never adjusted counts as the plain picture.
  const row=db.prepare('SELECT * FROM calibration WHERE player_id=?').get(req.params.id)??{zoom:1,x:0,y:0,mirror:0,delay:0};
  if(changedSince(row,req.body.was)) return res.status(409).json(changedError);
  db.prepare('INSERT OR REPLACE INTO calibration VALUES (?,?,?,?,?,?)').run(req.params.id,zoom,x,y,mirror?1:0,delay);
  res.sendStatus(204);
});
router.get('/sponsors',(req,res)=>{
  const match=String(req.query.match||'');
  res.json((db.prepare(`SELECT s.*,
    (SELECT json_group_array(tournament_id) FROM assignments WHERE sponsor_id=s.id) tournaments,
    (SELECT sum(seconds) FROM exposures WHERE sponsor_id=s.id) airtime,
    (SELECT sum(impressions) FROM exposures WHERE sponsor_id=s.id) impressions
    FROM sponsors s WHERE ?='' OR EXISTS (SELECT 1 FROM assignments a JOIN matches m ON m.tournament_id=a.tournament_id
      WHERE m.id=? AND a.sponsor_id=s.id) ORDER BY s.group_name,s.id`).all(match,match) as Sponsor[]).map(s=>({...s,live:liveFor(s)})));
});
router.post('/sponsors',(req,res)=>{
  const {id,name,logo,group_name,seconds,placement,screens,tournaments}=req.body,color=req.body.color??null;
  if(typeof name!=='string'||!name.trim())return res.status(400).json({error:'Enter a name.'});
  if(!isImage(logo))return res.status(400).json({error:'This logo cannot be used. Upload an image or use a full https link without a password.'});
  if(typeof group_name!=='string'||!Number.isInteger(seconds)||seconds<2||seconds>3600||
    !['top','bottom','left','right'].includes(placement)||!Array.isArray(screens)||!screens.every(s=>scenes.includes(s))||
    !Array.isArray(tournaments)||!tournaments.every(Number.isSafeInteger)||
    !(color===null||typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color))) return res.status(400).json({error:'These sponsor settings cannot be used. Check the form.'});
  const row=id?sponsorOf(id):undefined,title=name.trim();
  if(id&&!row)return res.status(404).json(goneError('sponsor'));
  if(row&&changedSince(row,req.body.was))return res.status(409).json(changedError);
  if(title!==row?.name&&db.prepare('SELECT 1 FROM sponsors WHERE name=? COLLATE NOCASE AND id IS NOT ?').get(title,id||null))
    return res.status(400).json({error:`There is already a sponsor named ${title}. Choose another name.`});
  if(!tournaments.every(t=>db.prepare('SELECT 1 FROM tournaments WHERE id=?').get(t)))
    return res.status(400).json({error:'A chosen event no longer exists. Untick it and save again.'});
  // Scripts send no `live` and are not asked.
  const question=row&&'live' in req.body&&req.body.live!==true&&taken(row,screens,tournaments);
  if(question)return res.status(409).json({error:question,live:true});
  try{
    const before=id&&logoOf(id);
    db.transaction(()=>{
      const args=[title,logo,group_name,seconds,placement,JSON.stringify(screens),color];
      const key=id || db.prepare('INSERT INTO sponsors(name,logo,group_name,seconds,placement,screens,color) VALUES (?,?,?,?,?,?,?)').run(...args).lastInsertRowid;
      if(id) db.prepare('UPDATE sponsors SET name=?,logo=?,group_name=?,seconds=?,placement=?,screens=?,color=? WHERE id=?').run(...args,id);
      db.prepare('DELETE FROM assignments WHERE sponsor_id=?').run(key);
      for(const tour of new Set(tournaments)) db.prepare('INSERT INTO assignments VALUES (?,?)').run(key,tour);
    })();
    dropUploads(db,[before]);
    res.sendStatus(204);
  }catch(error){console.error(error);res.status(500).json({error:'Could not save the sponsor. Nothing was saved.'});}
});
router.delete('/sponsors/:id',(req,res)=>{
  const row=sponsorOf(req.params.id);
  if(!row)return res.status(404).json(goneError('sponsor'));
  if(changedSince({...row,live:liveFor(row)},req.body?.was))return res.status(409).json(deleteError);
  const before=logoOf(req.params.id);
  db.prepare('DELETE FROM sponsors WHERE id=?').run(req.params.id);
  dropUploads(db,[before]);
  res.sendStatus(204);
});
export default router;
