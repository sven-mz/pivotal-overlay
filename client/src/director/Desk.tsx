import type {ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Link} from 'react-router-dom';
import {cn} from '@/lib/utils';
import {airOf,type DeskData} from './deskData';
import DeskNotices from './DeskNotices';
import type {Tab} from './Director';
import LayerSettings from './LayerSettings';
import Monitor from './Monitor';
import {demoMatch} from './playback';
import Preview from './Preview';
import {awaitsGame,hiddenByHud,layerLeft,layersOf,type Scene} from './program';
import Rundown from './Rundown';
import SceneBoard from './SceneBoard';
import SceneSettings from './SceneSettings';
import {RecoveryDialogs} from './ScoreRecovery';
import SetupPanel from './SetupPanel';
import ShowControls from './ShowControls';
import {clock} from './text';
import Transport from './Transport';
import UpNext from './UpNext';
import {readChoice,useChoice} from './useChoice';
import {useCommands} from './useCommands';
import {describe,useMatchDetails} from './useMatchDetails';
import {useQueue} from './useQueue';
import {useRecovery} from './useRecovery';
import {useShortcuts} from './useShortcuts';

type Props=Omit<DeskData,'details'|'fixed'>&{tab:Tab;/** Where the settings of the tab go. */panel:HTMLElement|null};

/** On screen only in the buy time, so it is worth a button even when switched on. */
const buyTime=['utility'];
/** Worth a button only while switched off. The other layers are details that say nothing on their own. */
const single=['score','radar','feed','teams','stats','series','sponsor'];

/** Controls what a match shows. */
export default function Desk({tab,panel,...props}:Props) {
  const {match,out,disabled,dock,send}=props,{game,program}=out;
  const details=useMatchDetails(match.id,out.revision,game),fixed=hiddenByHud(match);
  const desk={...props,details,fixed},air=airOf(desk);
  const picks=useChoice(air.base),{choice,choose}=picks,{scene:picked,layer}=choice;
  const chosen=readChoice(choice,air,desk),{scene}=chosen;
  const queue=useQueue(desk,air);
  const commands=useCommands(desk,air,picks,chosen,queue);
  const recovery=useRecovery(desk);
  const keys=useShortcuts(commands.perform,disabled,dock);
  const rehearsal=match.id===demoMatch;

  const hint=(action:string):ReactNode=>keys.on&&<span className="text-xs font-medium opacity-75">{keys.bindings[action]}</span>;
  const transport=<Transport desk={desk} choice={choice} chosen={chosen} queue={queue} commands={commands} hint={hint}/>;
  const list=(className?:string)=>{
    const shared={about:(item:Parameters<typeof describe>[0])=>describe(item,details,game),className};
    return program.mode==='manual'?<Rundown {...shared} rows={commands.rundown} disabled={disabled} onChange={items=>send({rundown:{items,was:commands.rundown}})}/>
      :<UpNext {...shared} {...queue.list} disabled={disabled||queue.finished}/>;
  };

  return <>
    <DeskNotices desk={desk} recovery={recovery}/>
    {!dock&&<div className="flex flex-wrap items-stretch gap-4">
      {/* Short windows shrink the picture, so the controls keep their place. */}
      <Monitor title={rehearsal?'Rehearsal':air.airing?'On air':'Output'} label={program.clear?'Nothing, graphics are cleared':out.output} live={air.airing&&!rehearsal} warning={out.alert&&!air.airing} src={'/overlay/'+match.id+'?monitor=1'}
        note={air.ends?`Back in ${clock(air.ends)}`:air.held?'Held':''} className="max-w-[max(420px,calc((100dvh-440px)*16/9))] flex-[640_1_420px] max-lg:max-w-none"/>
      {/* As high as the picture next to it, whatever it shows. */}
      <div className="relative min-h-[320px] min-w-0 flex-[440_1_340px]">
        {picked?<Preview match={match.id} choice={choice} chosen={chosen} onClose={()=>choose()}>{transport}</Preview>:list('absolute inset-0')}
      </div>
    </div>}
    <section aria-label="Controls" className={cn('@container border-y bg-card',dock?'sticky top-0 z-10 -mx-2.5 px-2.5 py-2':'-mx-4 px-4 py-3 lg:-mx-5 lg:px-5')}>
      <ShowControls desk={desk} air={air} commands={commands} hint={hint}/>
      {/* A dock has no preview. Its buttons are always there, so a pick never moves the scenes. */}
      {dock&&<div className="mt-2 flex items-center gap-2 border-t pt-2">{transport}</div>}
    </section>
    {chosen.unsponsored&&details.sponsors&&<p role="status" className="text-warning">This match has no sponsor for this scene. <Link className="underline" to="/admin/sponsors" target={dock?'_blank':undefined}>Set one up</Link> and assign it to the event of this match.</p>}
    {chosen.invented&&scene!=='game'&&!(scene==='playerCard'&&choice.player)&&<p role="status" className="text-warning">{awaitsGame(scene,choice,game)?'No game data yet. This scene comes on air as soon as CS2 sends some.':'No game data yet. On air, this scene shows only the teams until there is a result.'}</p>}
    <div className={dock?'':'-mx-4 -mt-4 -mb-4 flex-1 bg-card p-4 lg:-mx-5 lg:px-5'}>
      <SceneBoard rehearsal={rehearsal} selected={layer?undefined:picked} onAir={air.shown&&air.base} left={air.ends} onPick={k=>choose(k===picked&&!layer?undefined:k as Scene)}
        parts={layersOf(match.hud_component).filter(([k])=>buyTime.includes(k)||single.includes(k)&&(program.hidden.includes(k)||fixed.includes(k))).map(([key,name])=>({key,name,left:layerLeft(program,key,out.now)}))}
        part={layer} onPart={k=>k===layer?choose():choose('game',{layer:k})}/>
    </div>
    {dock&&list()}
    {dock && game?.allplayers && game.map?.phase==='live' && <section className="rounded-lg border bg-card p-3">
      <h2 className="mb-1 font-bold">Alive</h2>
      {Object.entries(game.allplayers).filter(([,p])=>p.state?.health>0).map(([id,p])=>
        <div className="flex justify-between gap-3" key={id}><span className="truncate">{p.team} {p.name}</span><span className="whitespace-nowrap">{p.state.health} HP</span></div>)}
    </section>}
    {panel&&createPortal(<>
      {tab==='scene'&&<SceneSettings desk={desk} choice={choice} chosen={chosen} queued={commands.queued} set={picks.set}/>}
      {tab==='layers'&&<LayerSettings desk={desk}/>}
      {/* Stays mounted, so nothing typed is lost while another tab is open. */}
      <div hidden={tab!=='setup'}><SetupPanel desk={desk} open={tab==='setup'} recovery={recovery} keys={keys}/></div>
    </>,panel)}
    <RecoveryDialogs match={match} recovery={recovery}/>
  </>;
}
