import type {Match} from '@/types/catalog';
import {awaitsGame,moments,type Program,type Queued,type SavedCard,type SavedRule,type Scene,type Stage} from './program';
import type {MatchDetails} from './useMatchDetails';
import type {Feed} from './useHealth';
import type {Output} from './useOutput';

/** What a window asks the server to change. */
export type Change = Partial<Omit<Program,'hidden'|'override'|'card'|'ownCard'|'cardStation'|'rules'|'ownRules'|'station'|'queue'|'rundown'>> & {/** `was` is the list it replaces, so a change somebody else just made is not lost. */queue?:{stage:Stage;items:Queued[]|null;age?:number;was:Queued[]|null};rundown?:{items:Queued[];was:Queued[]}|{add:Queued};next?:number;card?:SavedCard;/** Hides a layer (true) or takes that back. */hide?:Record<string,boolean>;show?:Record<string,number>;rules?:Partial<Record<Scene,SavedRule>>;focus?:boolean|null};

/** The match on the desk and what its parts may do with it. */
export type DeskData={match:Match;out:Output;feed?:Feed;details:MatchDetails;disabled:boolean;secret:string;dock:boolean;
  /** Layers that the HUD of the match has switched off for good. */
  fixed:string[];
  /** Resolves to whether the server took it. */
  send:(change:Change)=>Promise<boolean>};

/** What viewers see right now. */
export function airOf({match,out}:Pick<DeskData,'match'|'out'>) {
  const {program,game,manual}=out;
  const shown=program.clear||(out.scene==='game'&&!game?.map)||awaitsGame(out.scene,program,game)?undefined:out.scene;
  /** The scene held by hand. Cleared graphics come first, because then nothing is on air. */
  const held=program.clear?null:manual;
  return {shown,held,
    airing:!!shown&&out.isConnected&&(match.status==='live'||shown!=='game'),
    /** What can be picked: the cards at the end of a round belong to the HUD. */
    base:moments.includes(out.scene)?'game' as Scene:out.scene,
    /** Seconds until the scene on air goes on its own. */
    ends:held&&program.seconds?Math.max(0,Math.ceil(program.takenAt/1000+program.seconds-out.now/1000)):0};
}
export type Air=ReturnType<typeof airOf>;
