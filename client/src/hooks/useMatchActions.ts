import {useCallback} from 'react';
import {useLive} from '@/contexts/LiveContext';
import {useToast} from '@/contexts/ToastContext';
import {downloadConfig,overlayUrl} from '@/lib/match';
import {apiError,matchesApi} from '@/services/api';
import type {Match} from '@/types/catalog';

/** What to know before a match is deleted. */
export const deleteWarning = (match:Match)=>(match.status==='live'?'This match is live. Its HUD leaves OBS at once. ':'')
  +'Its veto, scores and round history are deleted too. This cannot be undone.';

/** Connects a match to OBS and CS2, or deletes it. */
export function useMatchActions() {
  const {showToast} = useToast();
  const {refresh} = useLive();
  const copy = useCallback(async (text:string,done:string)=>{
    try {await navigator.clipboard.writeText(text);showToast(done,'success');}
    catch {showToast('Could not copy. The link is '+text,'error');}
  },[showToast]);
  const copyOverlay = useCallback((id:string)=>copy(overlayUrl(id),'OBS link copied'),[copy]);
  const saveConfig = useCallback(async (match:Match)=>{
    try {await downloadConfig(match);showToast('CS2 config downloaded','success');}
    catch {showToast('Could not download the CS2 config. Check the admin key and server.','error');}
  },[showToast]);
  /** Resolves to whether the match is gone. */
  const remove = useCallback(async (match:Match)=>{
    try {await matchesApi.delete(match.id,match.status);showToast('Match deleted','success');refresh();return true;}
    catch(error) {showToast(apiError(error,'Could not delete the match.'),'error');refresh();return false;}
  },[refresh,showToast]);
  return {copy,copyOverlay,saveConfig,remove};
}
