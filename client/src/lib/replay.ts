type Side='CT'|'T';
/** A finished round as the server recorded it. All times are seconds from its start, all places x, y and z of the game.
    A path holds the time, the place and for players the direction in degrees. */
export type Replay={map:string;n:number;ct:number;winner:number|null;score:number[];ending?:string;length:number;
  players:{steam:string;name:string;side:string;path:number[][];died?:number}[];
  grenades:{type:string;path:number[][];end:number;open?:number;flames?:number[][]}[];
  bomb:{t:number;state:string;by?:string;spot:number[]}[];
  kills:{at:number;killer?:string;victim:string;team:number}[]};

/** Seconds a grenade can be seen going off. */
export const BURST=.7;
/** Seconds before the first kill or the plant at which a replay on air begins. */
const LEAD=12;
/** Seconds on air before everyone moves and after the end, so viewers find their way and see the result. */
const REST=1,HOLD=4;

/** Where something is at a moment, evenly between the two places it was seen at. */
export function spotAt(path:number[][],t:number){
  let i=path.length-1;
  while(i>0&&path[i][0]>t)i--;
  const a=path[i],b=path[i+1];
  if(!b||t<=a[0])return a.slice(1);
  const part=(t-a[0])/(b[0]-a[0]);
  return a.slice(1).map((v,k)=>{
    let d=b[k+1]-v;
    // The short way round, not once around.
    if(k===3)d=((d+180)%360+360)%360-180;
    return v+d*part;
  });
}
const teamOf=(r:Replay,side:string)=>(side==='CT')===(r.ct===1)?1:2;
export const sideOf=(r:Replay,team:number):Side=>(team===1)===(r.ct===1)?'CT':'T';

/** A grenade in the air, standing as a smoke or fire, or going off. `part` is how far a burst has come, from 0 to 1. */
export type Puff={state:'air'|'smoke'|'fire'|'burst';type:string;spots:number[][];trail:number[][];part:number};
/** Everything on the map at one moment. */
export function frameAt(r:Replay,t:number){
  const bomb=r.bomb.filter(b=>b.t<=t).at(-1);
  return {
    players:r.players.filter(p=>p.path[0][0]<=t+1).map(p=>({steam:p.steam,name:p.name,team:teamOf(r,p.side),dead:p.died!==undefined&&p.died<=t,
      bomb:bomb?.by===p.steam&&!!bomb.by,spot:spotAt(p.path,p.died===undefined?t:Math.min(t,p.died))})),
    grenades:r.grenades.flatMap((g):Puff[]=>{
      const from=g.path[0]?.[0];
      if(from===undefined||from>t)return [];
      if(g.type==='inferno')return t<=g.end&&g.flames?.length?[{state:'fire',type:g.type,spots:g.flames,trail:[],part:0}]:[];
      const spots=[spotAt(g.path,t)];
      if(g.type==='smoke'&&g.open!==undefined&&t>=g.open)return t<=g.end?[{state:'smoke',type:g.type,spots,trail:[],part:0}]:[];
      if(t<g.end)return [{state:'air',type:g.type,spots,part:0,trail:[...g.path.filter(p=>p[0]<t).map(p=>p.slice(1)),...spots]}];
      // One that was still flying when the round ended never went off.
      return (g.type==='frag'||g.type==='flashbang')&&g.end<r.length&&t<g.end+BURST?[{state:'burst',type:g.type,spots,trail:[],part:(t-g.end)/BURST}]:[];
    }),
    bomb:bomb&&!bomb.by?bomb:undefined,
  };
}

/** How the round ended, in words that follow the name of the winner. */
export function endedBy(r:Replay){
  if(r.ending==='defused')return 'Bomb defused';
  if(r.ending==='exploded')return 'Bomb exploded';
  const lost=r.players.filter(p=>r.winner&&teamOf(r,p.side)!==r.winner);
  return lost.length&&lost.every(p=>p.died!==undefined)?'Elimination':r.winner&&sideOf(r,r.winner)==='CT'?'Time ran out':'';
}

/** The moment of the round to show after `elapsed` of `seconds` on air. Skips the quiet start and is over in time, but never slower than real. */
export function momentAt(r:Replay,elapsed:number,seconds:number){
  const plant=r.bomb.find(b=>b.state==='planted')?.t??Infinity;
  const from=Math.max(0,Math.min(r.kills[0]?.at??Infinity,plant,r.length)-LEAD);
  const speed=Math.max(1,(r.length-from)/Math.max(1,seconds-REST-HOLD));
  return Math.min(r.length,from+Math.max(0,elapsed-REST)*speed);
}
