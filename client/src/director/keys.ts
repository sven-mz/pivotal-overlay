import type {CS2GameState} from '../types/gamestate';

/** Team 1 on 1 to 5, team 2 on 6 to 0, each in the order the game has them now. */
export function fillKeys(game:CS2GameState|null):string[]{
  const keys:string[]=Array(10).fill('');
  for(const [steam,p] of Object.entries(game?.allplayers||{}).sort(([,a],[,b])=>(a.observer_slot||10)-(b.observer_slot||10))){
    if(p.team!=='CT'&&p.team!=='T')continue;
    const start=p.team===(game?.team1Side||'CT')?0:5;
    const free=keys.findIndex((k,i)=>!k&&i>=start&&i<start+5);
    if(free>=0)keys[free]=steam;
  }
  return keys;
}
/** A player already on another key trades places. */
export function placeKey(keys:string[],at:number,steam:string):string[]{
  const next=[...keys],old=steam?keys.indexOf(steam):-1;
  if(old>=0)next[old]=keys[at];
  next[at]=steam;
  return next;
}

const standardKeys={cut:'F2',fade:'F3',clear:'F8',return:'F9',next:'F4'};
/** The shortcuts of the Director. A new one takes another key when its own is already used for something else. */
export function bindingsFrom(saved:string|null):Record<string,string>{
  const own:Record<string,string>=JSON.parse(saved||'{}');
  for(const [action,key] of Object.entries(standardKeys)){
    if(own[action])continue;
    const used=[...Object.values(own),...Object.entries(standardKeys).filter(([k])=>k!==action&&!own[k]).map(([,v])=>v)];
    own[action]=used.includes(key)?Array.from({length:12},(_,i)=>'F'+(i+1)).find(f=>!used.includes(f))??key:key;
  }
  return own;
}
