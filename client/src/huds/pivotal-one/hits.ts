import type {CS2Player} from '../../types/gamestate.ts';

/** What the watched player had done when the last data arrived. `hit` is their latest hit, `n` tells two equal ones apart. */
export type Hits={id:string;damage:number;kills:number;hit?:{n:number;damage:number;kill:boolean}};

/**
 * Follows the damage of one player. CS2 only counts it per round, so a hit is a rise of that number.
 * Damage with a grenade in hand is left out: it does not come from the crosshair.
 */
export function nextHits(last:Hits|undefined,id:string,state:CS2Player['state'],weapon?:string):Hits{
  const damage=state.round_totaldmg||0,kills=state.round_kills||0;
  if(last?.id!==id)return {id,damage,kills};
  if(last.damage===damage&&last.kills===kills)return last;
  const by=damage-last.damage;
  // A new round starts at zero again.
  if(by<0)return {id,damage,kills};
  if(!by||weapon==='Grenade'||weapon==='C4')return {...last,damage,kills};
  return {id,damage,kills,hit:{n:(last.hit?.n??0)+1,damage:by,kill:kills>last.kills}};
}
