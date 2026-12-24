/** Number of maps in a format like "BO3". Unknown formats count as a single map. */
export const bestOf=(format?:string)=>Number(/\d+/.exec(format||'')?.[0])||1;

/** Usual order of bans and picks: two bans, the picks, the remaining bans, then the decider. */
export function vetoPlan(format:string|undefined,count:number):string[]{
  const games=Math.min(bestOf(format),count),bans=count-games;
  const picks=games%2?games-1:games,first=Math.min(2,bans);
  return Array.from({length:count},(_,i)=>
    games%2&&i===count-1?'decider':i>=first&&i<first+picks?'pick':'ban');
}

/** What to call a map of the series that has not been played yet. `index` counts from 0. */
export function upcoming(index:number,format:string|undefined,wins:number[],next:boolean,decider=false){
  const need=Math.floor(bestOf(format)/2)+1;
  if(Math.max(...wins)>=need)return 'Not played';
  if(next)return 'Up next';
  if(decider)return 'Decider';
  return index<need+Math.min(...wins)?'Upcoming':'If needed';
}

/** Visible part of each 1024px radar image (left, top, right, bottom) and its average lightness. */
const areas:Record<string,number[]>={
  de_ancient:[127,77,872,935,63],de_anubis:[154,28,884,984,126],de_dust2:[54,15,973,1004,80],
  de_inferno:[71,66,972,948,62],de_mirage:[103,99,988,926,79],de_nuke:[63,280,997,770,143],
  de_overpass:[163,20,934,1015,114],de_train:[29,69,997,954,94],de_vertigo:[128,145,817,865,76],
  de_cbble:[33,0,944,986,98],de_cache:[31,176,965,875,139],
};
export function radarArea(map:string){
  const [l,t,r,b,light]=areas[map]||[24,24,1000,1000,90];
  // Some radars are drawn twice as dark as others. Bring them to a similar lightness.
  return {box:[l,t,r-l,b-t].join(' '),brightness:Math.min(2,Math.max(1,130/light))};
}
