type Player={steam:string;name:string;team:number;frags?:number;clutch?:number};
/** A finished round as the server keeps it. Times are missing in rounds recorded before they were saved. */
export type HighlightRound={map:string;n:number;winner:number|null;score:number[];players:Player[];
  began?:number;over?:number;kills?:{at:number;killer?:string;victim:string;team:number}[]};
export type Highlight={map:string;n:number;score:number[];name:string;team:number;what:string;
  /** Server time of the first and last kill of the moment, and the seconds from the start of the round to the first. */
  from?:number;to?:number;into?:number};

/** Aces, rounds won alone against two or more, and three or four kills, in the order they were played. */
export function highlights(rounds:HighlightRound[]):Highlight[]{
  return rounds.flatMap(r=>r.players.flatMap(p=>{
    const frags=p.frags??0,clutch=p.clutch??0;
    const what=[frags>=5&&'Ace',clutch>1&&p.team===r.winner&&'1v'+clutch+' won',(frags===3||frags===4)&&frags+' kills'].filter(Boolean).join(', ');
    if(!what)return [];
    // A kill whose killer is not certain is missing here. The moment then starts with the next one.
    const times=(r.kills??[]).filter(k=>k.killer===p.steam).map(k=>k.at);
    const alone=clutch>1&&p.team===r.winner?(r.kills??[]).filter(k=>k.victim!==p.steam&&k.team!==p.team).at(-1)?.at:undefined;
    const from=times.length||alone?Math.min(...times,...alone?[alone]:[]):undefined;
    // A clutch can end with the bomb instead of a kill.
    const to=from===undefined?undefined:alone?Math.max(r.over??0,...times,from):Math.max(...times);
    return [{map:r.map,n:r.n,score:r.score,name:p.name,team:p.team,what,from,to,
      into:from!==undefined&&r.began?Math.max(0,Math.round((from-r.began)/1000)):undefined}];
  }).sort((a,b)=>(a.from??0)-(b.from??0)));
}
