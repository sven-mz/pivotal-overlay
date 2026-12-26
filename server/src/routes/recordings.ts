import fs from 'node:fs';
import path from 'node:path';
import {Router} from 'express';
import {matchName} from '../database/matches';
import {addRecording,listRecordings,playback,recordingName,recordingsDir,sourceOf} from '../recorder';

const router=Router();
router.get('/',(_req,res)=>res.set('Cache-Control','no-store').json(listRecordings().map(r=>{
  const match=sourceOf(r.file);
  return {...r,name:match&&matchName(match)||null};
})));
/** The body is the file itself. */
router.put('/:file',async(req,res)=>{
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
router.delete('/:file',(req,res)=>{
  const found=listRecordings().find(r=>r.file===req.params.file);
  if(!found) return res.sendStatus(204);
  if(found.recording) return res.status(409).json({error:'This recording is still running. Stop it first.'});
  if(playback.file===found.file) return res.status(409).json({error:'This recording is being played. Stop the rehearsal first.'});
  try{fs.unlinkSync(path.join(recordingsDir,found.file));return res.sendStatus(204);}
  catch(error){console.error('Deleting a recording',error);return res.status(500).json({error:'The recording could not be deleted.'});}
});
export default router;
