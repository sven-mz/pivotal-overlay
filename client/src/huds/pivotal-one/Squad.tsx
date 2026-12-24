import type {CSSProperties,ReactNode} from 'react';
import Portrait from './Portrait';
import {useCutouts,type Person} from './cutouts';
import {fit,fitAll} from './text';

/**
 * The players of a team. Cut-out photos stand shoulder to shoulder in front of the big word.
 * A single photo with a background would show its edges there, so then the whole team gets cards.
 */
export default function Squad({word,logo,people,named=true}:{word:string;logo?:ReactNode;people:Person[];named?:boolean}){
  const cutouts=useCutouts(people),n=people.length;
  const sizes=(max:number)=>fitAll(people.map(p=>p.name),max,310);
  if(cutouts===undefined)return null;
  const title=(max:number,width:number)=><header className="fs-word">{logo}<h1 style={{fontSize:fit(word,max,width)}}>{word}</h1></header>;
  if(!cutouts)return <div className="fs-cards">
    {title(125,1400)}
    <ul>{people.map((p,i)=><li key={i} style={{'--i':i} as CSSProperties}><Portrait {...p}/>{named&&<b style={{fontSize:sizes(74)[i]}}>{p.name}</b>}</li>)}</ul>
  </div>;
  const left=(i:number)=>`calc(50% + var(--step) * ${i-(n-1)/2})`;
  return <div className="fs-squad">
    {title(named?304:410,named?1420:1900)}
    <ul>{people.map((p,i)=><li key={i} style={{'--i':i,left:left(i),zIndex:5-Math.round(Math.abs(i-(n-1)/2))} as CSSProperties}><Portrait {...p}/></li>)}</ul>
    {named&&<div className="fs-names">{people.map((p,i)=><b key={i} style={{left:left(i),fontSize:sizes(77)[i]}}>{p.name}</b>)}</div>}
  </div>;
}
