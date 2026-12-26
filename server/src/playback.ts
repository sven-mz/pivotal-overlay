import {Router} from 'express';
import {ownMatch,removeCopy} from './playbackMatch';
import {PlaybackSession,type Tools} from './playbackSession';
import {listRecordings,playback,sourceOf} from './recorder';
import {rehearsal} from './rehearsal';

/** Plays a recording in the Director without CS2. It runs in a copy of its match, so nothing of the real one changes.
    The copy is in no list, never on the fixed OBS link and gone after a stop or a restart of the server. */
export function playbackRouter(tools:Tools){
  // One that a restart of the server left behind.
  removeCopy();
  let session:PlaybackSession|undefined;
  const router=Router();

  function begin(file:string,source:string){
    session?.stop();
    if(session)tools.close(playback.id,true);
    playback.source=source;playback.file=file;
    session=new PlaybackSession(file,source,tools);
  }
  function stop(){
    session?.stop();
    session=undefined;playback.source=playback.file=null;
    removeCopy();tools.close(playback.id);
  }
  const view=()=>session?.view??{state:'idle'};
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
    if(other(req.body?.key))return res.status(409).json(replaced);
    if(!session||session.loading||session.error)return res.status(409).json({error:'No recording is being played.'});
    if(!session.command(req.body??{}))return res.sendStatus(400);
    return res.json(view());
  });
  router.delete('/',(req,res)=>{
    if(other(req.query.key))return res.status(409).json(replaced);
    stop();
    return res.sendStatus(204);
  });
  return router;
}
