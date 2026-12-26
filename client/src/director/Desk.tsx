import {dataPath} from '@/config';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Link} from 'react-router-dom';
import {X} from 'lucide-react';
import {ConfirmDialog,Segmented} from '@/components/admin/page';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import {Switch} from '@/components/ui/switch';
import {cn} from '@/lib/utils';
import {scoreOf} from '@/lib/match';
import {retry} from '@/lib/retry';
import {useStored} from '@/hooks/useStored';
import api,{apiError,playersApi} from '@/services/api';
import type {Match} from '@/types/catalog';
import type {Profile} from '@/pages/overlay/Camera';
import {canPlan,later,planOf,ruleFor,sceneNow,stageOf,withScene} from './automation';
import type {Tab} from './Director';
import GlobalKeys from './GlobalKeys';
import {bindingsFrom} from './keys';
import CardLimits from './CardLimits';
import Duration from './Duration';
import Monitor,{Picture} from './Monitor';
import {awaitsGame,covers,gameScenes,hiddenByHud,hudScenes,layerGroups,layerLeft,layersOf,moments,scenes,type SavedCard,type Queued,type SavedRule,type Scene,type Stage,type Program} from './program';
import RoundPicker from './RoundPicker';
import RuleForm from './RuleForm';
import Slots from './Slots';
import {RecordingPicker} from './DemoPlayer';
import {demoMatch} from './playback';
import Recording from './Recording';
import SceneBoard from './SceneBoard';
import Rundown from './Rundown';
import UpNext from './UpNext';
import type {MapRow} from './Scenes';
import {useGlobalKeys} from './useGlobalKeys';
import {sponsorsOn,type Sponsor} from './sponsors';
import type {Feed} from './useHealth';
import type {Output} from './useOutput';

export type Change = Partial<Omit<Program,'hidden'|'override'|'card'|'ownCard'|'cardStation'|'rules'|'ownRules'|'station'|'queue'|'rundown'>> & {/** `was` is the list it replaces, so a change somebody else just made is not lost. */queue?:{stage:Stage;items:Queued[]|null;age?:number;was:Queued[]|null};rundown?:{items:Queued[];was:Queued[]}|{add:Queued};next?:number;card?:SavedCard;/** Hides a layer (true) or takes that back. */hide?:Record<string,boolean>;show?:Record<string,number>;rules?:Partial<Record<Scene,SavedRule>>;focus?:boolean|null};
type Props={match:Match;out:Output;feed?:Feed;disabled:boolean;secret:string;/** Resolves to whether the server took it. */send:(change:Change)=>Promise<boolean>;dock:boolean;tab:Tab;panel:HTMLElement|null};

const actions:Record<string,string>={cut:'Cut',fade:'Fade',clear:'Clear graphics',return:'Release',next:'Next in Manual'};
const addTo={timeout:'Add to timeout',intermission:'Add to break',gameover:'Add to map end'};
const clock=(n:number)=>n<60?n+' s':Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
const modeHelp={manual:['You run the show.','Nothing changes until you cut.'],assist:['Assist suggests scenes.','You put them on air.'],auto:['Auto follows the match.','']};
/** On screen only in the buy time, so it is worth a button even when switched on. */
const buyTime=['utility'];
/** Worth a button only while switched off. The other layers are details that say nothing on their own. */
const single=['score','radar','feed','teams','stats','series','sponsor'];

function Field({label,children}:{label:string;children:ReactNode}) {
  return <label className="grid min-w-0 gap-1.5 text-[13px] leading-[18px] text-muted-foreground">{label}{children}</label>;
}
export function Toggle({label,checked,disabled,onChange}:{label:string;checked:boolean;disabled:boolean;onChange:(on:boolean)=>void}) {
  return <label className="flex min-h-11 items-center justify-between gap-2.5 border-t">{label}<Switch checked={checked} disabled={disabled} onCheckedChange={onChange}/></label>;
}
/** Moves the start of a match that is late, so the countdown runs again. */
function StartIn({match,disabled,secret}:{match:string;disabled:boolean;secret:string}) {
  const [minutes,set]=useState('10'),[note,say]=useState('');
  const n=Number(minutes),valid=Number.isInteger(n)&&n>0&&n<=600;
  async function save(){
    try{await api.put('/matches/'+match+'/start',{minutes:n},{headers:{Authorization:'Bearer '+secret}});say('The countdown runs to the new start.');}
    catch(e){say(apiError(e,'The start was not changed.'));}
  }
  return <div className="grid gap-1.5"><Field label="New start in minutes"><span className="flex gap-2"><Input type="number" min={1} max={600} value={minutes} onChange={e=>{set(e.target.value);say('');}}/>
    <Button variant="outline" disabled={disabled||!valid} onClick={save}>Set start</Button></span></Field>
    {note&&<p role="status" className={help}>{note}</p>}</div>;
}
function Fold({title,children}:{title:string;children:ReactNode}) {
  return <details className="group border-t first:border-t-0"><summary className="flex min-h-11 items-center justify-between font-semibold">{title}
    <span className="text-[13px] font-normal text-muted-foreground"><span className="group-open:hidden">Open</span><span className="hidden group-open:inline">Close</span></span></summary>
    <div className="grid gap-2 pb-3">{children}</div></details>;
}
const missing='Cannot load match details. Trying again.';
const help='text-[13px] leading-[17px] text-muted-foreground';

export default function Desk({match,out,feed,disabled,secret,send,dock,tab,panel}:Props){
  const {game,program,revision,suggestion,situation,focused,stale,manual}=out;
  const {team1_id:first,team2_id:second}=match;
  const health=feed?.health;
  const [maps,setMaps]=useState<MapRow[]>([]);
  const [sponsors,logos]=useState<Sponsor[]>();
  const [players,roster]=useState<(Profile & {team_short_name?:string})[]>([]);
  /** The scene in the preview. Without one the box shows what comes next. */
  const [picked,select]=useState<Scene>();
  /** A layer of the game HUD chosen in place of the scene itself. */
  const [layer,arm]=useState('');
  const [title,caption]=useState('');
  const [seconds,duration]=useState(0);
  const [player,pick]=useState('');
  const [round,replay]=useState('');
  const [sponsor,brand]=useState(0);
  /** Rounds typed for the recovery. They belong to one map and start with its score. */
  const [typed,score]=useState<{map:number;a?:string;b?:string}>();
  const [offer,propose]=useState({map:0,name:'',a:0,b:0});
  const [error,warn]=useState('');
  const [asking,ask]=useState<'reset'|'restore'|'reopen'>();
  const [hotkeys,keys]=useState(false);
  const [bindings,bind]=useStored('director.shortcuts',bindingsFrom);
  const rundown=program.rundown??[],manualMode=program.mode==='manual';
  const last=maps.filter(m=>m.status==='live'||m.status==='completed').at(-1);
  const now=last?.status==='live'&&game?.map?.name===last.map_name?scoreOf(game):null;
  const own=typed&&typed.map===last?.id?typed:undefined;
  const a=own?.a??String(now?.first??last?.team1_score??0),b=own?.b??String(now?.second??last?.team2_score??0);
  const valid=[a,b].every(n=>/^\d{1,3}$/.test(n));
  const fixed=hiddenByHud(match);
  const count=Object.keys(game?.allplayers||{}).length;
  const shown=program.clear||(out.scene==='game'&&!game?.map)||awaitsGame(out.scene,program,game)?undefined:out.scene;
  const airing=!!shown&&out.isConnected&&(match.status==='live'||shown!=='game');
  /** What can be picked: the cards at the end of a round belong to the HUD. */
  const base=moments.includes(out.scene)?'game':out.scene;
  /** The settings are those of the scene in the preview, otherwise of the one on air. */
  const scene=picked??base;
  const params=new URLSearchParams({monitor:'1',cue:scene,title,seconds:String(seconds),sponsor:String(sponsor),player,round,...(layer&&{layer})});
  /** Counts what was chosen, so an answer of the server never closes a newer choice. */
  const picks=useRef(0);
  function choose(next?:Scene){picks.current++;select(next);arm('');caption('');duration(0);pick('');replay('');brand(0);}
  /** A setting changed without a preview opens one for the scene on air, because it only counts with the next cut. */
  const setting=<T,>(set:(v:T)=>void)=>(v:T)=>{picks.current++;if(!picked)select(base);set(v);};
  /** A refused command keeps what was chosen for it. */
  async function closeAfter(sent:Promise<boolean>){
    const at=picks.current;
    if(await sent&&at===picks.current)choose();
  }
  /** The scoreboard, the player card, the economy and the layers below the game HUD are only shown for a while. */
  const part=!!layer||scene!=='game'&&hudScenes.includes(scene);
  const partTime=Math.min(seconds||10,3600),layerOn=!!layer&&layerLeft(program,layer,out.now)>0;
  const layerNames=layersOf(match.hud_component);
  const chosen=layer?layerNames.find(([k])=>k===layer)?.[1]??layer:scenes[scene];
  /** Pivotal One has no place for a caption in the running game and above a wall of logos. */
  const captioned=!layer&&!(['game','sponsor'].includes(scene)&&(match.hud_component||'pivotal-one')==='pivotal-one');
  const invented=!!picked&&gameScenes.includes(scene)&&out.isConnected&&!game?.map;
  const unsponsored=!!picked&&scene==='sponsor'&&!sponsorsOn(sponsors??[],'sponsor',sponsor).length;
  function take(transition:'cut'|'fade'){
    if(!picked||unsponsored)return;
    closeAfter(send(layer?{show:{[layer]:layerOn?0:partTime}}
      :{scene,transition,title:captioned?title:'',seconds:part?partTime:seconds,player,round,sponsor,clear:false}));
  }
  /** The scene held by hand. Cleared graphics come first, because then nothing is on air. */
  const held=program.clear?null:manual;
  const release=()=>send({scene:null,clear:false,sponsor:0,title:'',seconds:0});
  const change=(mode:Program['mode'])=>{
    // The scene that Auto has on air stays, so nothing changes until somebody cuts. One above the game goes when its time is over.
    const stays=program.mode==='auto'&&mode!=='auto'&&!manual&&base!=='game'&&!awaitsGame(base,program,game);
    const left=out.cue.left??Math.ceil(Number(game?.phase_countdowns?.phase_ends_in)||0);
    send({mode,...(stays&&{...sceneNow(base,game,out.item,players,match),transition:'cut',seconds:hudScenes.includes(base)?Math.max(1,left||10):0})});
  };
  /** Opens the suggested scene with everything that Auto would show in it. */
  function suggest(next:Scene){
    const now=sceneNow(next,game,out.cue.item,players,match);
    choose(next);caption(now.title);pick(now.player);replay(now.round);brand(now.sponsor);duration(out.cue.item?.seconds??0);
  }
  /** Up next shows a later moment instead of what comes first. Once that moment is on, it comes first itself. */
  const [early,look]=useState<Stage>();
  const finished=!game?.map&&match.status==='completed';
  const plannable=manualMode||finished?[]:later.filter(s=>canPlan(game,s)),ahead=early&&plannable.find(s=>s===early);
  if(early&&game?.map&&!canPlan(game,early))look(undefined);
  // While a round is played the game data does not say whether there is a sponsor for the break.
  const plan=planOf(ahead?{...game!,sponsored:!!sponsorsOn(sponsors??[],'sponsor').length}:game,match,out.shown,out.elapsed,maps.some(m=>m.veto_type&&m.map_name),out.blocked,ahead);
  const queue=(items:Queued[]|null,age?:number)=>send({queue:{stage:plan.stage,items,was:program.queue?.[plan.stage]?.items??null,...(items&&age!==undefined&&{age})}});
  /** Seconds in the queue of Auto. The picture is covered, so a full-screen scene never stays there without being asked to. */
  const queued=part?partTime:Math.min(seconds,3600)||ruleFor(program,scene).duration||10;
  function add(){
    // Without a player the card would pick one itself. Here "Observed player" was chosen.
    const chosen=player||(scene==='playerCard'?'observed':'');
    const options={...(title&&captioned&&{title}),...(chosen&&{player:chosen}),...(round&&{round}),...(sponsor&&{sponsor})};
    closeAfter(manualMode?send({rundown:{add:{scene,seconds:part?partTime:Math.min(seconds,3600),...options}}})
      :queue(withScene(plan,{scene,seconds:queued,...options}),plan.age));
  }
  const next=()=>{if(manualMode&&rundown.length)send({next:rundown.length,transition:ruleFor(program,rundown[0].scene).transition});};
  /** What was chosen for a scene in a queue, in words. */
  const about=(i:Queued)=>{
    const [on,n]=i.round?.split('/')??[];
    return [i.title&&'"'+i.title+'"',i.player&&(i.player==='observed'?'Observed player':players.find(p=>String(p.id)===i.player)?.nickname??game?.allplayers?.[i.player]?.name??'Unknown player'),
      n&&'Round '+n+' on '+(maps.find(m=>m.map_name===on)?.map_display_name||on),i.sponsor&&'Sponsor '+(sponsors?.find(s=>s.id===i.sponsor)?.name??'unknown')].filter(Boolean).join(', ');
  };
  useEffect(()=>retry(()=>Promise.all([api.get('/matches/'+match.id+'/maps'),api.get('/sponsors',{params:{match:match.id}}),playersApi.forMatch(match.id)]),
    ([m,s,p])=>{setMaps(m.data);logos(s.data);roster(p.data);warn(e=>e===missing?'':e);},()=>warn(missing)),[match.id,revision,game?.map?.name,game?.map?.phase]);
  function perform(action:string){
    const direct=action.startsWith('scene:')?action.slice(6) as Scene:undefined;
    if(disabled)return;
    if(action==='cut'||action==='fade'&&!layer)take(action);
    else if(action==='fade')return;
    else if(action==='next')next();
    else if(action==='return'||direct&&direct===held){if(held)release();}
    else if(direct){
      if(direct==='sponsor'&&!sponsorsOn(sponsors??[],'sponsor').length)return;
      send({...sceneNow(direct,game,undefined,players,match),transition:ruleFor(program,direct).transition,seconds:direct!=='game'&&hudScenes.includes(direct)?10:0,clear:false});
    }
    else if(action==='clear')send({clear:!program.clear});
  }
  const everywhere=useGlobalKeys(!dock,perform);
  useEffect(()=>{
    if(!hotkeys||disabled)return;
    const listen=(e:KeyboardEvent)=>{
      if(e.repeat||e.ctrlKey||e.altKey||e.metaKey||/INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement)?.tagName))return;
      const action=Object.keys(bindings).find(k=>bindings[k]===e.key);
      if(!action)return;
      e.preventDefault();
      perform(action);
    };
    window.addEventListener('keydown',listen);return ()=>window.removeEventListener('keydown',listen);
  });
  async function recover(action:'resume'|'reset'|'restore'|'reopen'|'playInstead'){
    try{
      await api.post('/recovery/'+match.id,{action,confirm:match.id,mapId:action==='reopen'?last?.id:offer.map,a:offer.a,b:offer.b,map:health?.wrong?.map},{headers:{Authorization:'Bearer '+secret}});
      // While input is paused the banner says so, in every window and until somebody resumes it.
      warn('');score(undefined);
    }catch(e){warn(apiError(e,'Recovery failed. Verify the match, selected map and admin key.'));}
  }
  /** Seconds until the scene on air goes on its own. */
  const ends=held&&program.seconds?Math.max(0,Math.ceil(program.takenAt/1000+program.seconds-out.now/1000)):0;
  const shortcut=(k:string)=>hotkeys&&<span className="text-xs font-medium opacity-75">{bindings[k]}</span>;

  const panels=<>
    {tab==='scene'&&<>
      <h2 className="mb-3 text-xl leading-[26px] font-bold">{chosen}</h2>
      <div className="grid gap-3.5">
        {captioned&&<Field label="Caption"><Input maxLength={120} value={title} onChange={e=>setting(caption)(e.target.value)} placeholder="Automatic"/></Field>}
        <div className="grid min-w-0 gap-1.5"><span className="text-[13px] leading-[18px] text-muted-foreground">Hold for</span>
          <Duration key={picked} value={seconds} open={part?'Standard, 10 seconds':manualMode?'Until released':'No set time'} onChange={setting(duration)}/></div>
        {part&&<p className={help}>Shown for {partTime} seconds, then the game HUD returns.{layer&&covers(out.scene,game)&&<strong className="text-warning"> A full-screen scene covers the layers right now.</strong>}</p>}
        {picked&&!part&&!manualMode&&!seconds&&<p className={help}>Cut and Fade keep it {program.mode==='auto'?'until the next round':'until you release it'}. The queue shows it for {queued} seconds.</p>}
        {scene==='playerCard'&&<Field label="Player"><NativeSelect value={player} onChange={e=>setting(pick)(e.target.value)}><option value="">Observed player</option>
          {player&&!players.some(p=>String(p.id)===player)&&<option value={player}>{game?.allplayers?.[player]?.name??'Unknown player'}</option>}
          {[first,second,null].map(team=>{
            const subset=players.filter(p=>team?p.team_id===team:p.team_id!==first&&p.team_id!==second);
            return subset.length?<optgroup key={team||'other'} label={team?subset[0].team_short_name:'Other players'}>
              {subset.map(p=><option key={p.id} value={p.id}>{p.nickname}</option>)}
            </optgroup>:null;
          })}</NativeSelect></Field>}
        {scene==='replay'&&<Field label="Round"><RoundPicker match={match.id} maps={maps} value={round} onChange={setting(replay)} moment={`${game?.map?.name}/${game?.map?.phase}/${game?.map?.round}`}/></Field>}
        {scene==='starting'&&match.status==='upcoming'&&<StartIn match={match.id} disabled={disabled} secret={secret}/>}
        <Field label="Sponsor"><NativeSelect value={sponsor} onChange={e=>setting(brand)(+e.target.value)}><option value="0">All</option>
          {sponsors?.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</NativeSelect></Field>
      </div>
      <h2 className="mt-6 mb-1.5 font-semibold">Automatic graphics</h2>
      <Toggle label="1 against many" checked={program.clutch} disabled={disabled||program.mode!=='auto'} onChange={clutch=>send({clutch})}/>
      <Toggle label="1 against 1" checked={program.duel} disabled={disabled||program.mode!=='auto'} onChange={duel=>send({duel})}/>
      <Toggle label="Player cameras" checked={program.cameras} disabled={disabled} onChange={cameras=>send({cameras})}/>
    </>}
    {tab==='layers'&&<>
      <h2 className="mb-1.5 font-bold">HUD layers</h2>
      <p className={cn(help,'mb-1.5')}>For this match only.{fixed.length>0&&<> Grayed out ones are off for every match with this HUD. Change them under <Link className="underline" to="/admin/huds" target={dock?'_blank':undefined}>Broadcast, HUD</Link>.</>} To show one for a few seconds, pick it under In-game.</p>
      {layerGroups(match.hud_component).map(g=><fieldset key={g.name} className="mt-3 min-w-0">
        <legend className="mb-1 text-[13px] font-semibold text-muted-foreground">{g.name}</legend>
        {g.layers.map(([k,name])=><Toggle key={k} label={name} checked={!program.hidden.includes(k)&&!fixed.includes(k)} disabled={disabled||fixed.includes(k)}
          onChange={on=>send({hide:{[k]:!on},show:{[k]:0}})}/>)}
      </fieldset>)}
    </>}
    {/* Stays mounted, so nothing typed is lost while another tab is open. */}
    <div hidden={tab!=='setup'}>
      <Fold title="Automation rules">
        <RuleForm rules={program.rules} own={program.ownRules} disabled={disabled} remove="Remove own rule" onSave={(scene,rule)=>send({rules:{[scene]:rule}})}
          note={k=>program.ownRules.includes(k)?'Only for this match. Without its own rule, that of its station or the standard counts.'
            :(program.rules[k]?'From '+program.station+'.':'Standard rule.')+' Saving here changes this match only.'}/>
      </Fold>
      <Fold title="Player card in the buy time">
        <CardLimits card={program.card} own={!!program.ownCard} remove="Remove own limits" disabled={disabled} onSave={card=>send({card})}/>
        <p className={help}>{program.ownCard?'Only for this match. Without its own limits, those of its station or the standard count.'
          :(program.cardStation?'From '+program.cardStation+'.':'Standard limits.')+' Saving here changes this match only.'}</p>
        <p className={help}>{ruleFor(program,'playerCard').enabled?'A player who reaches the limit is shown before the economy, in auto mode. Changes count from the next buy time.':'Player card is switched off in the automation rules, so it does not appear.'}</p>
      </Fold>
      <Fold title="Fixed observer keys"><Slots match={match} game={game} station={!!health?.station} left={!!health?.keysLeft} disabled={disabled} secret={secret}/></Fold>
      <Fold title="Shortcuts">
        <label className="flex items-center gap-2 font-semibold"><input className="size-4" type="checkbox" checked={hotkeys} onChange={e=>keys(e.target.checked)}/>Use in this window</label>
        {Object.entries(bindings).map(([k,v])=><label className="flex items-center justify-between gap-3" key={k}>{actions[k]??k}<NativeSelect className="w-24" value={v} onChange={e=>{
          bind(k,e.target.value);
        }}>{Array.from({length:12},(_,i)=>'F'+(i+1)).map(f=><option disabled={Object.values(bindings).includes(f)&&v!==f} key={f}>{f}</option>)}</NativeSelect></label>)}
        {everywhere.here&&<GlobalKeys keys={everywhere} actions={actions}/>}
      </Fold>
      {match.id!==demoMatch&&<Fold title="Recording">{tab==='setup'&&<><Recording match={match.id} disabled={disabled} secret={secret}/>
        {!dock&&<RecordingPicker disabled={disabled} secret={secret}/>}</>}</Fold>}
      <Fold title="Score recovery">
        <p className={help}>Changes pause incoming scores. Resume only after the game matches the restored score. A reset or restore cannot be undone, so the server first saves a copy in {dataPath('backups')}.</p>
        {last?.status==='completed'&&<Button variant="outline" disabled={disabled} onClick={()=>ask('reopen')}>Reopen map</Button>}
        {last&&<><strong>{last.map_display_name}</strong><div className="grid grid-cols-2 gap-2">
          <Field label={match.team1_name}><Input min="0" max="999" type="number" value={a} onChange={e=>score({...own,map:last.id,a:e.target.value})}/></Field>
          <Field label={match.team2_name}><Input min="0" max="999" type="number" value={b} onChange={e=>score({...own,map:last.id,b:e.target.value})}/></Field>
        </div><Button variant="outline" disabled={disabled||!valid} onClick={()=>{propose({map:last.id,name:last.map_display_name,a:+a,b:+b});ask('restore');}}>Restore latest map</Button></>}
        <Button variant="destructive" disabled={disabled} onClick={()=>ask('reset')}>Reset series</Button>
      </Fold>
      <div className="flex flex-wrap gap-2 border-t pt-3">
        <Button asChild variant="outline" size="sm"><Link to={'/admin/matches/'+match.id+'/history'} target="_blank">History</Link></Button><Button asChild variant="outline" size="sm"><Link to="/admin/cameras" target="_blank">Cameras</Link></Button>
      </div>
    </div>
  </>;

  const idle=disabled||!picked||unsponsored;
  const transport=<>
    <Button className="h-11 min-w-0 flex-1 bg-preview text-base font-bold text-preview-foreground hover:bg-preview/85" disabled={idle} onClick={()=>take('cut')}>
      <span className="truncate">{!picked?'Pick a scene':(layer?layerOn?'Hide ':'Show ':'Cut to ')+chosen}</span>{picked&&part&&!layerOn&&<span className="font-medium">{partTime} s</span>}{shortcut('cut')}</Button>
    <Button variant="outline" className="h-11" disabled={idle||!!layer} onClick={()=>take('fade')}>Fade {shortcut('fade')}</Button>
    <Button variant="outline" className="h-11" disabled={idle||!!layer||(manualMode?rundown.length>=30:finished||plan.rows.length>=11)} onClick={add}>{ahead?addTo[ahead]:'Add to queue'}</Button>
  </>;
  const moment=stageOf(game);
  const upNext={about,ahead,later:plannable,onAhead:look,here:moment==='timeout'?'Timeout':moment==='warmup'?'Warmup':moment==='buy'?'Buy time':'Next round',plan:finished?{...plan,rows:[]}:plan,mode:program.mode,held:!!held,disabled:disabled||finished,onChange:queue,
    intro:plan.running||ahead?undefined:!game?.map?match.status==='upcoming'?{name:'Starting soon',note:'Now, until CS2 sends data'}:undefined
      :program.hidden.includes('moments')||fixed.includes('moments')?undefined:{name:'Round won',note:'When the round ends, on its own',seconds:ruleFor(program,'round').duration}};

  const list=(className?:string)=>manualMode?<Rundown rows={rundown} about={about} disabled={disabled} onChange={items=>send({rundown:{items,was:rundown}})} className={className}/>:<UpNext {...upNext} className={className}/>;

  return <>
    {health?.held&&<div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-warning bg-card px-3 py-2 text-warning"><span>Incoming scores are paused. Resume only after the game matches the restored score.</span>
      <Button size="sm" disabled={disabled} onClick={()=>recover('resume')}>Resume</Button></div>}
    {health?.wrong?<div role="status" className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-warning bg-card px-3 py-2 text-warning"><span>{health.wrong.text}</span>
      {health.wrong.kind==='other'?<Button size="sm" disabled={disabled} onClick={()=>recover('playInstead')}>Use this map</Button>
        :<Button size="sm" disabled={disabled} onClick={()=>ask('reopen')}>Reopen map</Button>}</div>
      :health?.warning&&<p className="text-warning">{health.warning}</p>}
    {health?.absent?.length?<p role="status" className="text-warning">Left the game: {health.absent.map(p=>`${p.name||p.steamid} (${p.team}, ${clock(Math.floor(p.for/1000))})`).join(', ')}. Consider a technical pause.</p>
      :game?.map?.phase==='live'&&count!==10&&<p className="text-warning">{count} of 10 players in the game data.</p>}
    {error&&<p role="status" className="text-warning">{error}</p>}
    {!dock&&<div className="flex flex-wrap items-stretch gap-4">
      {/* Short windows shrink the picture, so the controls keep their place. */}
      <Monitor title={match.id===demoMatch?'Rehearsal':airing?'On air':'Output'} label={program.clear?'Nothing, graphics are cleared':out.output} live={airing&&match.id!==demoMatch} warning={out.alert&&!airing} src={'/overlay/'+match.id+'?monitor=1'}
        note={ends?`Back in ${clock(ends)}`:held?'Held':''} className="max-w-[max(420px,calc((100dvh-440px)*16/9))] flex-[640_1_420px] max-lg:max-w-none"/>
      {/* As high as the picture next to it, whatever it shows. */}
      <div className="relative min-h-[320px] min-w-0 flex-[440_1_340px]">
        {picked?<section aria-label="Preview" className="absolute inset-0 flex flex-col overflow-hidden rounded-xl border-2 border-preview bg-card">
          <div className="flex min-h-10 items-center gap-2.5 pr-1.5 pl-3.5"><span className="rounded-md bg-preview px-2.5 py-0.5 text-[13px] leading-[18px] font-bold text-preview-foreground">Preview</span>
            <strong className="truncate font-semibold">{chosen}</strong>{invented&&<span className="truncate text-[13px] text-muted-foreground">Demo data</span>}
            <Button variant="ghost" size="icon" className="ml-auto size-8 text-muted-foreground" aria-label="Close the preview" onClick={()=>choose()}><X/></Button></div>
          <div className="grid min-h-0 flex-1 place-items-center bg-[#2b3038] [container-type:size]"><Picture title="Preview" src={'/overlay/'+match.id+'?'+params} className="w-[min(100cqw,calc(100cqh*16/9))]"/></div>
          <div className="flex items-center gap-2 p-3">{transport}</div>
        </section>:list('absolute inset-0')}
      </div>
    </div>}
    <section aria-label="Controls" className={cn('@container border-y bg-card',dock?'sticky top-0 z-10 -mx-2.5 px-2.5 py-2':'-mx-4 px-4 py-3 lg:-mx-5 lg:px-5')}>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        <div className="w-full @md:w-60"><Segmented label="Show mode" value={program.mode} disabled={disabled} onChange={change}
          options={[{value:'auto',name:'Auto'},{value:'assist',name:'Assist'},{value:'manual',name:'Manual'}]}/></div>
        {/* The buttons stay where they are, whatever happens in the match. */}
        <div role="status" className="flex min-h-(--control) min-w-0 flex-1 basis-full flex-wrap items-center gap-x-3 gap-y-1 @lg:basis-56">
          {situation?<>
            <strong className="font-semibold">{situation.label}, {situation.solo?.name || (situation.left[0].name+' vs '+situation.right[0].name)}</strong>
            <Button disabled={disabled||program.clear||stale||out.scene!=='game'} onClick={()=>send({focus:!focused})}>{focused?'Return to HUD':'Show clutch'}</Button>
            {program.override?.round===situation.round&&<Button variant="outline" disabled={disabled} onClick={()=>send({focus:null})}>Automatic</Button>}
          </>:program.mode==='assist'&&suggestion&&suggestion!==out.scene&&!program.clear?<>
            <span className="text-muted-foreground">Suggested</span><Button variant="outline" className="border-preview text-preview-ink" onClick={()=>suggest(suggestion)}>{scenes[suggestion]}</Button>
          </>:<p className="min-w-0"><strong className={cn('font-semibold',(program.clear||held)&&'text-warning')}>{program.clear?'Graphics are cleared.':held?'You hold '+scenes[held]:modeHelp[program.mode][0]}</strong>{' '}
            <span className="text-muted-foreground">{program.clear?'Viewers see the game only.':held?ends?`for ${clock(ends)}.`:program.mode==='auto'?'until the next round.':'until you release it.':modeHelp[program.mode][1]}</span></p>}
        </div>
        {manualMode&&<Button className="max-w-72 min-w-36 max-@lg:flex-1" disabled={disabled||!rundown.length} onClick={next}><span className="truncate">{rundown.length?'Next: '+scenes[rundown[0].scene]:'Next'}</span> {shortcut('next')}</Button>}
        <Button variant="outline" className={cn('min-w-36 max-@lg:flex-1',held&&'border-warning text-warning')} disabled={disabled||program.clear||!held&&(program.mode==='manual'||!shown)}
          onClick={()=>held?release():send({...sceneNow(base,game,out.item,players,match),transition:'cut',seconds:0,clear:false})}>{held?program.mode==='auto'?'Resume auto':'Release':'Hold this scene'} {held&&shortcut('return')}</Button>
        <Button variant={program.clear?'default':'destructive'} className="min-w-36 max-@lg:flex-1" disabled={disabled} onClick={()=>send({clear:!program.clear})}>{program.clear?'Restore graphics':'Clear graphics'} {shortcut('clear')}</Button>
      </div>
      {/* A dock has no preview. Its buttons are always there, so a pick never moves the scenes. */}
      {dock&&<div className="mt-2 flex items-center gap-2 border-t pt-2">{transport}</div>}
    </section>
    {unsponsored&&sponsors&&<p role="status" className="text-warning">This match has no sponsor for this scene. <Link className="underline" to="/admin/sponsors" target={dock?'_blank':undefined}>Set one up</Link> and assign it to the event of this match.</p>}
    {invented&&scene!=='game'&&!(scene==='playerCard'&&player)&&<p role="status" className="text-warning">{awaitsGame(scene,{player},game)?'No game data yet. This scene comes on air as soon as CS2 sends some.':'No game data yet. On air, this scene shows only the teams until there is a result.'}</p>}
    <div className={dock?'':'-mx-4 -mt-4 -mb-4 flex-1 bg-card p-4 lg:-mx-5 lg:px-5'}>
    <SceneBoard rehearsal={match.id===demoMatch} selected={layer?undefined:picked} onAir={shown&&base} left={ends} onPick={k=>choose(k===picked&&!layer?undefined:k as Scene)}
      parts={layerNames.filter(([k])=>buyTime.includes(k)||single.includes(k)&&(program.hidden.includes(k)||fixed.includes(k))).map(([key,name])=>({key,name,left:layerLeft(program,key,out.now)}))}
      part={layer} onPart={k=>{choose(k===layer?undefined:'game');if(k!==layer)arm(k);}}/>
    </div>
    {dock&&list()}
    {dock && game?.allplayers && game.map?.phase==='live' && <section className="rounded-lg border bg-card p-3">
      <h2 className="mb-1 font-bold">Alive</h2>
      {Object.entries(game.allplayers).filter(([,p])=>p.state?.health>0).map(([id,p])=>
        <div className="flex justify-between gap-3" key={id}><span className="truncate">{p.team} {p.name}</span><span className="whitespace-nowrap">{p.state.health} HP</span></div>)}
    </section>}
  {panel&&createPortal(panels,panel)}
  <ConfirmDialog open={asking==='reset'} onOpenChange={()=>ask(undefined)} title="Reset this series?" action="Reset series" onConfirm={()=>recover('reset')}>
    Erases all scores, results and round history for {match.team1_name} vs {match.team2_name}. The veto is kept and incoming scores pause.</ConfirmDialog>
  <ConfirmDialog open={asking==='restore'} onOpenChange={()=>ask(undefined)} title={`Reopen ${offer.name} at ${offer.a} : ${offer.b}?`} action="Restore map" onConfirm={()=>recover('restore')}>
    Later rounds and final results are removed. Incoming scores pause.</ConfirmDialog>
  <ConfirmDialog open={asking==='reopen'} onOpenChange={()=>ask(undefined)} title={`Reopen ${last?.map_display_name}?`} action="Reopen map" onConfirm={()=>recover('reopen')}>
    Its result is removed and the match is live again. The score then follows CS2 on its own. Load the round in CS2 first.</ConfirmDialog>
  </>;
}
