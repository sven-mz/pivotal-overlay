import {useRef,useState} from 'react';
import type {Air,DeskData} from './deskData';
import {gameScenes,hudScenes,layerLeft,layersOf,scenes,type Scene} from './program';
import {sponsorsOn} from './sponsors';

/** What is chosen for the next cut. */
export type Choice={
  /** The scene in the preview. Without one the box shows what comes next. */
  scene?:Scene;
  /** A layer of the game HUD chosen in place of the scene itself. */
  layer:string;
  title:string;seconds:number;player:string;round:string;sponsor:number};
const nothing:Choice={layer:'',title:'',seconds:0,player:'',round:'',sponsor:0};

export function useChoice(base:Scene) {
  const [choice,put]=useState(nothing);
  /** Counts what was chosen, so an answer of the server never closes a newer choice. */
  const picks=useRef(0);
  /** Opens a scene in the preview. Without one it closes. */
  function choose(scene?:Scene,settings?:Partial<Choice>){picks.current++;put({...nothing,...settings,scene});}
  /** A setting changed without a preview opens one for the scene on air, because it only counts with the next cut. */
  function set(settings:Partial<Choice>){picks.current++;put(c=>({...c,scene:c.scene??base,...settings}));}
  /** A refused command keeps what was chosen for it. */
  async function closeAfter(sent:Promise<boolean>){
    const at=picks.current;
    if(await sent&&at===picks.current)choose();
  }
  return {choice,choose,set,closeAfter};
}

/** What follows from a choice. The settings are those of the scene in the preview, otherwise of the one on air. */
export function readChoice({scene:picked,layer,seconds,sponsor}:Choice,{base}:Air,{match,out,details}:DeskData) {
  const {program,game}=out,scene=picked??base,names=layersOf(match.hud_component);
  /** The scoreboard, the player card, the economy and the layers below the game HUD are only shown for a while. */
  const part=!!layer||scene!=='game'&&hudScenes.includes(scene);
  return {scene,part,partTime:Math.min(seconds||10,3600),
    name:layer?names.find(([k])=>k===layer)?.[1]??layer:scenes[scene],
    layerOn:!!layer&&layerLeft(program,layer,out.now)>0,
    /** Pivotal One has no place for a caption in the running game and above a wall of logos. */
    captioned:!layer&&!(['game','sponsor'].includes(scene)&&(match.hud_component||'pivotal-one')==='pivotal-one'),
    invented:!!picked&&gameScenes.includes(scene)&&out.isConnected&&!game?.map,
    unsponsored:!!picked&&scene==='sponsor'&&!sponsorsOn(details.sponsors??[],'sponsor',sponsor).length};
}
export type Chosen=ReturnType<typeof readChoice>;
