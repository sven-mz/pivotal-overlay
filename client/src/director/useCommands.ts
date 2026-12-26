import {ruleFor,sceneNow,withScene} from './automation';
import type {Air,DeskData} from './deskData';
import {awaitsGame,hudScenes,type Program,type Scene} from './program';
import {sponsorsOn} from './sponsors';
import type {Chosen,useChoice} from './useChoice';
import type {Queue} from './useQueue';

/** Everything that the buttons and shortcuts of the desk do on air. */
export function useCommands({match,out,details,disabled,send}:DeskData,{held,base}:Air,{choice,choose,closeAfter}:ReturnType<typeof useChoice>,chosen:Chosen,queue:Queue) {
  const {game,program}=out,{players,sponsors}=details;
  const {scene:picked,layer,title,seconds,player,round,sponsor}=choice,{scene,part,partTime,captioned}=chosen;
  const manual=program.mode==='manual',rundown=program.rundown??[];

  function take(transition:'cut'|'fade'){
    if(!picked||chosen.unsponsored)return;
    closeAfter(send(layer?{show:{[layer]:chosen.layerOn?0:partTime}}
      :{scene,transition,title:captioned?title:'',seconds:part?partTime:seconds,player,round,sponsor,clear:false}));
  }
  /** Seconds in the queue of Auto. The picture is covered, so a full-screen scene never stays there without being asked to. */
  const queued=part?partTime:Math.min(seconds,3600)||ruleFor(program,scene).duration||10;
  function add(){
    // Without a player the card would pick one itself. Here "Observed player" was chosen.
    const who=player||(scene==='playerCard'?'observed':'');
    const options={...(title&&captioned&&{title}),...(who&&{player:who}),...(round&&{round}),...(sponsor&&{sponsor})};
    closeAfter(manual?send({rundown:{add:{scene,seconds:part?partTime:Math.min(seconds,3600),...options}}})
      :queue.save(withScene(queue.plan,{scene,seconds:queued,...options}),queue.plan.age));
  }
  const next=()=>{if(manual&&rundown.length)send({next:rundown.length,transition:ruleFor(program,rundown[0].scene).transition});};
  const release=()=>send({scene:null,clear:false,sponsor:0,title:'',seconds:0});
  const hold=()=>send({...sceneNow(base,game,out.item,players,match),transition:'cut',seconds:0,clear:false});
  const clear=()=>send({clear:!program.clear});
  function change(mode:Program['mode']){
    // The scene that Auto has on air stays, so nothing changes until somebody cuts. One above the game goes when its time is over.
    const stays=program.mode==='auto'&&mode!=='auto'&&!out.manual&&base!=='game'&&!awaitsGame(base,program,game);
    const left=out.cue.left??Math.ceil(Number(game?.phase_countdowns?.phase_ends_in)||0);
    send({mode,...(stays&&{...sceneNow(base,game,out.item,players,match),transition:'cut',seconds:hudScenes.includes(base)?Math.max(1,left||10):0})});
  }
  /** Opens the suggested scene with everything that Auto would show in it. */
  function suggest(next:Scene){
    const {title,player,round,sponsor}=sceneNow(next,game,out.cue.item,players,match);
    choose(next,{title,player,round,sponsor,seconds:out.cue.item?.seconds??0});
  }
  /** Puts a scene on air at once, without the preview. Pressed again, it releases the scene. */
  function direct(scene:Scene){
    if(scene===held)release();
    else if(scene!=='sponsor'||sponsorsOn(sponsors??[],'sponsor').length)
      send({...sceneNow(scene,game,undefined,players,match),transition:ruleFor(program,scene).transition,seconds:scene!=='game'&&hudScenes.includes(scene)?10:0,clear:false});
  }
  /** The action of a shortcut. */
  function perform(action:string){
    if(disabled)return;
    if(action.startsWith('scene:'))direct(action.slice(6) as Scene);
    else if(action==='cut'||action==='fade'&&!layer)take(action);
    else if(action==='next')next();
    else if(action==='return'){if(held)release();}
    else if(action==='clear')clear();
  }
  return {rundown,queued,take,add,next,release,hold,clear,change,suggest,perform};
}
export type Commands=ReturnType<typeof useCommands>;
