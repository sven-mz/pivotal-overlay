import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import api,{apiError} from '@/services/api';
import type {DeskData} from './deskData';
import Duration from './Duration';
import {Field,Toggle} from './fields';
import {covers} from './program';
import RoundPicker from './RoundPicker';
import {help} from './text';
import type {Choice,Chosen} from './useChoice';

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

/** The settings of the next cut, and what comes on its own above the game. */
export default function SceneSettings({desk:{match,out,details,disabled,secret,send},choice,chosen:{scene,name,part,partTime,captioned},queued,set}:{desk:DeskData;choice:Choice;chosen:Chosen;/** Seconds that the queue of Auto would show it. */queued:number;set:(settings:Partial<Choice>)=>void}) {
  const {game,program}=out,{maps,players,sponsors}=details,{scene:picked,layer,title,seconds,player,round,sponsor}=choice;
  const {team1_id:first,team2_id:second}=match,manual=program.mode==='manual';
  return <>
    <h2 className="mb-3 text-xl leading-[26px] font-bold">{name}</h2>
    <div className="grid gap-3.5">
      {captioned&&<Field label="Caption"><Input maxLength={120} value={title} onChange={e=>set({title:e.target.value})} placeholder="Automatic"/></Field>}
      <div className="grid min-w-0 gap-1.5"><span className="text-[13px] leading-[18px] text-muted-foreground">Hold for</span>
        <Duration key={picked} value={seconds} open={part?'Standard, 10 seconds':manual?'Until released':'No set time'} onChange={seconds=>set({seconds})}/></div>
      {part&&<p className={help}>Shown for {partTime} seconds, then the game HUD returns.{layer&&covers(out.scene,game)&&<strong className="text-warning"> A full-screen scene covers the layers right now.</strong>}</p>}
      {picked&&!part&&!manual&&!seconds&&<p className={help}>Cut and Fade keep it {program.mode==='auto'?'until the next round':'until you release it'}. The queue shows it for {queued} seconds.</p>}
      {scene==='playerCard'&&<Field label="Player"><NativeSelect value={player} onChange={e=>set({player:e.target.value})}><option value="">Observed player</option>
        {player&&!players.some(p=>String(p.id)===player)&&<option value={player}>{game?.allplayers?.[player]?.name??'Unknown player'}</option>}
        {[first,second,null].map(team=>{
          const subset=players.filter(p=>team?p.team_id===team:p.team_id!==first&&p.team_id!==second);
          return subset.length?<optgroup key={team||'other'} label={team?subset[0].team_short_name:'Other players'}>
            {subset.map(p=><option key={p.id} value={p.id}>{p.nickname}</option>)}
          </optgroup>:null;
        })}</NativeSelect></Field>}
      {scene==='replay'&&<Field label="Round"><RoundPicker match={match.id} maps={maps} value={round} onChange={round=>set({round})} moment={`${game?.map?.name}/${game?.map?.phase}/${game?.map?.round}`}/></Field>}
      {scene==='starting'&&match.status==='upcoming'&&<StartIn match={match.id} disabled={disabled} secret={secret}/>}
      <Field label="Sponsor"><NativeSelect value={sponsor} onChange={e=>set({sponsor:+e.target.value})}><option value="0">All</option>
        {sponsors?.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</NativeSelect></Field>
    </div>
    <h2 className="mt-6 mb-1.5 font-semibold">Automatic graphics</h2>
    <Toggle label="1 against many" checked={program.clutch} disabled={disabled||program.mode!=='auto'} onChange={clutch=>send({clutch})}/>
    <Toggle label="1 against 1" checked={program.duel} disabled={disabled||program.mode!=='auto'} onChange={duel=>send({duel})}/>
    <Toggle label="Player cameras" checked={program.cameras} disabled={disabled} onChange={cameras=>send({cameras})}/>
  </>;
}
