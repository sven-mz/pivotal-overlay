import type {CSSProperties,ReactNode} from 'react';
import type {CS2GameState} from '@/types/gamestate';
import {roundHalves,type Ending,type Side} from '@/lib/board';
import {swaps} from './rounds';

const icons:Record<Ending,ReactNode>={
  elimination:<path fill="currentColor" fillRule="evenodd" d="M12 2c-5.100 0-9 3.700-9 8.500 0 2.900 1.500 5.200 3.500 6.500v3A1.500 1.500 0 0 0 8 21.500h1.700V19h1.500v2.500h1.600V19h1.500v2.500H16a1.500 1.500 0 0 0 1.500-1.500v-3c2-1.300 3.500-3.600 3.500-6.500C21 5.700 17.100 2 12 2ZM8.300 9.300a2.300 2.300 0 1 1 0 4.600 2.300 2.300 0 0 1 0-4.600Zm7.400 0a2.300 2.300 0 1 1 0 4.600 2.300 2.300 0 0 1 0-4.600ZM12 13.800l1.300 2.600h-2.600Z"/>,
  bomb:<path fill="currentColor" d="m12 1 2.400 5.700 5.100-3.500-1.700 5.900 6.200.6-5.300 3.300 4.300 4.500-6.100-.7.800 6.200-4.600-4.100L9.700 24l-1.300-6.100L2.900 20l2.500-5.600L0 12.500l5.500-2.200L2.200 5l5.900 1.500Z"/>,
  defuse:<><path fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" d="M4 2.500c1 4.500 4 7.500 8 9.500 4 2 6.500 5 7.500 9.500M20 2.500c-1 4.500-4 7.500-8 9.500-4 2-6.500 5-7.500 9.500"/><circle cx="12" cy="12" r="2.600" fill="currentColor"/></>,
  time:<path fill="none" stroke="currentColor" strokeWidth="2.800" strokeLinecap="round" d="M12 5.500a8.300 8.300 0 1 0 0 16.600 8.300 8.300 0 0 0 0-16.600ZM9.500 1.800h5M12 9.500V14l3 1.800"/>,
};
const Icon=({of}:{of:Ending})=><svg viewBox="0 0 24 24" aria-hidden="true">{icons[of]}</svg>;
const endings:[Ending,string][]=[['elimination','Elimination'],['bomb','Bomb exploded'],['defuse','Bomb defused'],['time','Time ran out']];

const other=(side:Side):Side=>side==='CT'?'T':'CT';

/** Who won each round and how. Team 1 is on top. A bar has the color of the side its team played in that round, so the colors change with the sides. */
export default function History({game,startedAs,reg,half,logos,sideInks}:{game:CS2GameState;startedAs:Side;reg:number;half:number;logos:ReactNode[];sideInks:Record<Side,CSSProperties>}){
  const all=roundHalves(game.map!,startedAs,{reg,half});
  /** Side of a team in the round with this number. */
  const sideOf=(n:number,team:number)=>(swaps(n-1,reg,half)%2===1)!==(team===1)?other(startedAs):startedAs;
  const overtimes=Array.from({length:(all.length-2)/2},(_,i)=>({name:'OT '+(i+1),rounds:[...all[2+i*2],...all[3+i*2]],main:false}));
  const halves=[0,1].map(i=>({name:i?'2nd half':'1st half',rounds:all[i],main:true}));
  // Two overtimes fit next to the halves. With more, the halves shrink to their score and the latest overtimes stay readable.
  const packed=overtimes.length>2;
  const period=({name,rounds,main}:typeof halves[number])=>{
    const won=[0,1].map(t=>rounds.filter(r=>r.winner===t).length),small=main&&packed;
    const tag=(team:number)=>{const side=sideOf(rounds[0].n,team);return <div>{logos[team]}<i style={sideInks[side]}>{side}</i></div>;};
    return <section key={name} className={small?'packed':''} style={{flexGrow:small?3:rounds.length}}>
      <header>{main&&!packed&&tag(0)}<span>{name}{won[0]+won[1]>0&&<b>{won[0]} – {won[1]}</b>}</span>{main&&!packed&&tag(1)}</header>
      {!small&&<ol>{rounds.map(r=>{
        const clutch=game.clutches?.[r.n];
        return <li key={r.n} className={r.winner==null?'open':''}>{r.winner!=null&&<div className={r.winner?'low':''} style={{...sideInks[sideOf(r.n,r.winner)],'--i':r.n} as CSSProperties}>{r.ending&&<Icon of={r.ending}/>}{clutch&&<small>1v{clutch.count}</small>}</div>}<b>{r.n}</b></li>;
      })}</ol>}
    </section>;
  };
  return <>
    <div className={'fs-rounds'+(overtimes.length?' extra':'')}>{[...halves,...overtimes.slice(-4)].map(period)}</div>
    <ul className="fs-legend">{endings.map(([k,name])=><li key={k}><Icon of={k}/>{name}</li>)}</ul>
  </>;
}
