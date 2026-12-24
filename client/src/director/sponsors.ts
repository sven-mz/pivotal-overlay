import type {Scene} from './program';

export type Sponsor={id:number;name:string;logo:string;group_name:string;seconds:number;placement:string;screens:string;tournaments:string;
  /** The brand color. Logos in their own colors stand on a plate of it. */
  color?:string|null;impressions?:number;airtime?:number;
  /** The live matches that can show it. */
  live?:string|null};

/** Scenes that show the sponsors of another one. The logos of the HUD stay while cards come and go above it. */
export const sponsorScene:Partial<Record<Scene,Scene>>={bomb:'game',round:'game',ace:'game',clutchWin:'game',roundMvp:'game',scoreboard:'game',playerCard:'game',end:'starting'};
/** The place of Pivotal One above the kill feed. The main sponsor comes between every partner, so it is seen most. */
export function oneAtATime<T extends Sponsor>(list:T[],now:number):T[]{
  const mains=list.filter(isMain),partners=list.filter(s=>!isMain(s));
  const turns=mains.length&&partners.length?partners.flatMap((p,i)=>[mains[i%mains.length],p]):list;
  return onScreen(turns,1,now);
}
/** Plate and logo for the color the HUD gives sponsor logos: their own colors on the brand color, black on a light plate,
    or white or one color on the dark panel. */
export function logoLook(sponsor:Pick<Sponsor,'color'>,color?:string|null):{plate?:string;dark:boolean}{
  if(!color)return {plate:sponsor.color||undefined,dark:!sponsor.color};
  return color==='#000000'?{plate:'#e9ebef',dark:false}:{dark:true};
}
/** Logos on screen at once. Above that number they take turns. Full-screen scenes show few at a time, so the viewer can read them; only the sponsor wall shows them all.
    `plates` is the strip of Pivotal One, where every logo has a field of its own. */
export const ROOM={hud:2,bar:2,plates:4,full:6};
/** The main sponsor keeps its place while the partners take turns. */
export const isMain=(s:Pick<Sponsor,'group_name'>)=>s.group_name==='Main';

/** Every sponsor of a scene, the main one first. A sponsor chosen by hand stands alone, also in a scene it is not set up for. */
export function sponsorsOn<T extends Sponsor>(items:T[],scene:Scene,selected=0):T[]{
  const list=items.filter(s=>JSON.parse(s.screens).includes(sponsorScene[scene]??scene));
  const one=items.find(s=>s.id===selected);
  return one?[one]:[...list.filter(isMain),...list.filter(s=>!isMain(s))];
}

/** The logos on screen right now. They stay put while there is room, otherwise even groups take turns. */
export function onScreen<T extends Sponsor>(list:T[],room:number,now:number):T[]{
  if(list.length<=room)return list;
  const mains=list.filter(isMain),fixed=mains.length<room?mains:[];
  const rest=list.filter(s=>!fixed.includes(s)),groups=Math.ceil(rest.length/(room-fixed.length));
  const turns=Array.from({length:groups},(_,i)=>rest.slice(Math.ceil(i*rest.length/groups),Math.ceil((i+1)*rest.length/groups)));
  const lengths=turns.map(t=>Math.max(...t.map(s=>s.seconds)));
  let cursor=(now/1000)%lengths.reduce((a,b)=>a+b,0);
  return [...fixed,...turns[lengths.findIndex(n=>(cursor-=n)<0)]??turns[0]];
}

/** Most logos are 3.5 times as wide as high. */
const USUAL=3.5;
/** How much to shrink a logo, so a very wide one covers no more of its box than a usual one. In a low box a wide logo
    would otherwise fill the whole width and look twice as big. Narrow logos keep their size, because they cannot grow. */
export function balance(width:number,height:number,ratio:number){
  if(!(width>0&&height>0&&ratio>USUAL))return 1;
  const usual=Math.min(width,height*USUAL),area=usual*usual/USUAL;
  return Math.min(1,Math.sqrt(area*ratio)/Math.min(width,height*ratio));
}
