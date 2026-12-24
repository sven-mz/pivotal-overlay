import {useMemo} from 'react';
import {useGameState} from '@/hooks/useGameState';
import type {Match} from '@/types/catalog';
import {useClock,useScene} from './automation';
import {awaitsGame,detectClutch,onAir,scenes,shownNow,withHud} from './program';

/** What a match is showing right now. Shared by the bar, the match list and the Director. */
export function useOutput(match?:Match) {
  const {gameState:game,isConnected,program,revision} = useGameState(match?.id);
  const situation = detectClutch(game);
  const lit = shownNow(program,useClock());
  const shown = useMemo(()=>withHud(program,match,lit),[program,match,lit]);
  const {scene,item,stale,now,suggestion,manual,cue,blocked,elapsed} = useScene(game,shown,match);
  const focused = onAir(program,situation);
  const map = game?.map;
  const alert = !!match && (!isConnected || program.clear || stale || !map);
  const output = !isConnected?'Disconnected':program.clear?'Cleared':awaitsGame(scene,program,game)?scenes[scene]+', waiting for game':scene!=='game'?scenes[scene]:stale?'No fresh data'
    :focused && situation?situation.label:map?'Game HUD':'Waiting for game';
  return {now,item,game,isConnected,program,revision,situation,scene,stale,suggestion,manual,cue,blocked,elapsed,shown,focused,alert,output};
}
export type Output = ReturnType<typeof useOutput>;
