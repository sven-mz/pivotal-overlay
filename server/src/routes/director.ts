import {Router} from 'express';
import {safeName} from '../cs2';
import {pickCurrent} from '../current';
import {backup} from '../database/backup';
import {matchExists} from '../database/matches';
import db from '../database/schema';
import {LiveMatch} from '../liveMatch';
import {KeysError,observerKeys} from '../observerKeys';
import {playback,startRecording,status as recordingStatus,stopRecording} from '../recorder';
import {reportObs} from '../streams';

/** What the Director asks and does for a match that runs. */
const router=Router();
router.post('/director/unlock',(_req,res)=>res.sendStatus(204));
router.patch('/director/:id',(req,res)=>{
  if(!matchExists(req.params.id)) return res.sendStatus(404);
  const patch=req.body;
  if(!patch||!Object.keys(patch).length) return res.sendStatus(400);
  const match=LiveMatch.of(req.params.id),refused=match.change(patch);
  if(!refused) return res.json(match.outgoing);
  return refused.error?res.status(refused.status).json({error:refused.error}):res.sendStatus(refused.status);
});
// Fixed number keys for the observer. Saved only once CS2 has accepted them, so the HUD never shows keys that do something else.
router.get('/director/:id/slots',(req,res)=>{
  if(!matchExists(req.params.id)) return res.sendStatus(404);
  return res.json(observerKeys.slots(req.params.id));
});
/** Recording of the raw game data, for real test data and to play a match again. */
router.get('/director/:id/recording',(req,res)=>res.set('Cache-Control','no-store').json(recordingStatus(req.params.id)));
router.put('/director/:id/recording',async(req,res)=>{
  const id=req.params.id;
  if(!matchExists(id)) return res.sendStatus(404);
  if(typeof req.body?.on!=='boolean') return res.sendStatus(400);
  if(id===playback.id) return res.status(409).json({error:'This match is played from a recording already.'});
  try{res.json(req.body.on?startRecording(id):await stopRecording(id));}
  catch(error){console.error('Recording',error);res.status(500).json({error:'Could not write the recording.'});}
});
/** The Director tells what OBS does, because only the PC with OBS can ask it. */
router.put('/director/:id/obs',(req,res)=>{
  const {stream,record}=req.body||{};
  if(!matchExists(req.params.id)) return res.sendStatus(404);
  if(typeof stream!=='boolean'||typeof record!=='boolean') return res.sendStatus(400);
  reportObs(req.params.id,stream,record);
  return res.sendStatus(204);
});
router.put('/director/:id/slots',async(req,res)=>{
  const id=req.params.id;
  if(!matchExists(id)) return res.sendStatus(404);
  const {slots,port,was}=req.body||{};
  if(!slots||typeof slots!=='object'||!Number.isInteger(port)||port<1024||port>65535) return res.status(400).json({error:'Use a console port from 1024 to 65535.'});
  const entries=Object.entries(slots) as [string,number][];
  if(entries.some(([,k])=>!Number.isInteger(k)||k<0||k>9)||new Set(entries.map(([,k])=>k)).size!==entries.length)
    return res.status(400).json({error:'Use every key from 0 to 9 once at most.'});
  if(observerKeys.changed(id,was)) return res.status(409).json({error:'Somebody else just changed the keys. Check them and try again.'});
  const live=LiveMatch.peek(id).data.allplayers||{};
  const names:Record<number,string>={};
  for(const [steam,k] of entries){
    const name=Object.keys(live).includes(steam)?live[steam].name:undefined;
    if(name===undefined) return res.status(409).json({error:'A chosen player is no longer in the game. Fill the keys again.'});
    if(!safeName(name)) return res.status(409).json({error:'The name '+name+' cannot be used in the CS2 console. Leave this player out or have the name changed.'});
    names[k]=name;
  }
  try{await (entries.length?observerKeys.apply(id,slots,names,port):observerKeys.release(id,port));}
  catch(error){
    if(error instanceof KeysError) return res.status(error.status).json({error:error.message});
    throw error;
  }
  return res.sendStatus(204);
});
// The match behind the fixed OBS link.
let current:string|null=null;
router.get('/current',(_req,res)=>{
  current=pickCurrent(current,Date.now(),LiveMatch.peek);
  res.set('Cache-Control','no-store').json({id:current});
});
router.get('/diagnostics/:id',(req,res)=>{res.json(LiveMatch.peek(req.params.id).diagnostics);});
router.post('/recovery/:id',async(req,res)=>{
  const id=req.params.id;
  if(!matchExists(id)) return res.sendStatus(404);
  const {action,mapId,a,b,map}=req.body;
  if(action==='resume'){
    LiveMatch.of(id).resume();
    return res.sendStatus(204);
  }
  if(action==='playInstead'){
    try{if(!LiveMatch.of(id).playInstead(map)) return res.status(409).json({error:'CS2 no longer sends this map.'});}
    catch(e){return res.status(409).json({error:(e as Error).message});}
    return res.sendStatus(204);
  }
  if(!['reset','restore','reopen'].includes(action) || req.body.confirm!==id) return res.sendStatus(400);
  await backup(db,'recovery');
  if(!matchExists(id)) return res.sendStatus(404);
  if(action==='reopen'){
    try{LiveMatch.of(id).reopen(mapId);}catch(e){return res.status(409).json({error:(e as Error).message});}
  }
  else try{LiveMatch.of(id).recover(action,mapId,a,b);}catch{return res.status(409).json({error:'Check scores and select the most recent played map.'});}
  return res.sendStatus(204);
});
export default router;
