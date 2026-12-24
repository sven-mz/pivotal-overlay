import {createContext,useContext} from 'react';
import type {Match} from '@/types/catalog';

export type Live = {
  matches:Match[];loaded:boolean;server:boolean;
  live:Match[];
  /** The live match shown in the bar, and its place in the list. */
  current?:Match;index:number;
  /** Nothing is live, but this match is over and still on air: its overlay is open, or the fixed link shows it. */
  ended?:Match;
  next?:Match;
  step:(by:number)=>void;
  refresh:()=>void;
};
export const LiveContext = createContext<Live|undefined>(undefined);
export function useLive() {
  const value = useContext(LiveContext);
  if (!value) throw new Error('useLive must be used within LiveProvider');
  return value;
}
