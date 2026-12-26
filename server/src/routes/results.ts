import {Router} from 'express';
import {matchExists} from '../database/matches';
import db from '../database/schema';
import {LiveMatch} from '../liveMatch';
import {setResult} from '../matchEngine';

/** What the operator does to the result and the start of a match by hand. */
const router=Router();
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
router.put('/:id/maps/:mapId/result',(req,res)=>{
  const id=req.params.id;
  if(!matchExists(id)) return res.sendStatus(404);
  const {winner,score1=0,score2=0,was}=req.body||{};
  if(![1,2,null].includes(winner)||![score1,score2].every(n=>Number.isInteger(n)&&n>=0&&n<=999))
    return res.status(400).json({error:'Choose a winner and scores from 0 to 999.'});
  // Scenes and graphics name the team with more rounds as the winner.
  if(winner&&(winner===1?score1<score2:score2<score1)) return res.status(400).json({error:'The winner cannot have fewer rounds.'});
  const reason=resultChanged(id,Number(req.params.mapId),was);
  if(reason) return res.status(409).json({error:reason});
  let name:string;
  try{name=setResult(id,Number(req.params.mapId),winner,score1,score2);}catch(e){return res.status(409).json({error:(e as Error).message});}
  LiveMatch.of(id).correct(name,winner?[score1,score2]:null);
  return res.json(db.prepare('SELECT status FROM matches WHERE id=?').get(id));
});
/** Moves the planned start of a match that is late. Outputs then count down to the new time. */
router.put('/:id/start',(req,res)=>{
  const {minutes}=req.body||{};
  if(!Number.isInteger(minutes)||minutes<1||minutes>600) return res.status(400).json({error:'Use 1 to 600 minutes.'});
  const row=db.prepare('SELECT status FROM matches WHERE id=?').get(req.params.id) as {status:string}|undefined;
  if(!row) return res.sendStatus(404);
  if(row.status!=='upcoming') return res.status(409).json({error:'This match has already started.'});
  db.prepare("UPDATE matches SET match_date=datetime('now',?),updated_at=CURRENT_TIMESTAMP WHERE id=?").run('+'+minutes+' minutes',req.params.id);
  return res.sendStatus(204);
});
export default router;
