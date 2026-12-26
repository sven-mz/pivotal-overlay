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

/** Shortcuts of the desktop app that work while another program is in front. `on` switches them on, an empty key removes one. */
const globalKeys={on:'',cut:'Ctrl+Alt+F2',fade:'Ctrl+Alt+F3',next:'Ctrl+Alt+F4',clear:'Ctrl+Alt+F8',return:'Ctrl+Alt+F9'};
export const globalFrom=(saved:string|null):Record<string,string>=>({...globalKeys,...JSON.parse(saved||'{}')});
type Press=Pick<KeyboardEvent,'key'|'code'|'ctrlKey'|'altKey'|'shiftKey'|'metaKey'>;
const numpad:Record<string,string>={Add:'numadd',Subtract:'numsub',Multiply:'nummult',Divide:'numdiv',Decimal:'numdec'};
/** The name that the app has for a pressed key. Undefined for one that must not be taken from every other program,
    such as Ctrl + C, or Ctrl + Alt + Q, which types an @ on a German keyboard. */
export function shortcutOf(e:Press):string|undefined{
  if(e.metaKey)return undefined;
  const pad=/^Numpad(.+)$/.exec(e.code)?.[1],strong=e.ctrlKey||e.altKey;
  const key=/^F\d+$/.test(e.key)&&!(e.key==='F4'&&e.altKey&&!e.ctrlKey)?e.key
    :pad?/^\d$/.test(pad)?'num'+pad:numpad[pad]
    :/^(Insert|Home|End|PageUp|PageDown)$/.test(e.key)?strong?e.key:undefined
    :strong&&e.shiftKey?/^[a-z]$/i.test(e.key)?e.key.toUpperCase():/^Digit(\d)$/.exec(e.code)?.[1]:undefined;
  return key&&[e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',key].filter(Boolean).join('+');
}

/** What a shortcut can do, apart from the scenes. */
export const actions:Record<string,string>={cut:'Cut',fade:'Fade',clear:'Clear graphics',return:'Release',next:'Next in Manual'};
