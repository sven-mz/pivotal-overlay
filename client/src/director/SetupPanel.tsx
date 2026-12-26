import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';
import {NativeSelect} from '@/components/ui/native-select';
import {ruleFor} from './automation';
import CardLimits from './CardLimits';
import {RecordingPicker} from './DemoPlayer';
import type {DeskData} from './deskData';
import {Fold} from './fields';
import GlobalKeys from './GlobalKeys';
import {actions} from './keys';
import {demoMatch} from './playback';
import Recording from './Recording';
import RuleForm from './RuleForm';
import ScoreRecovery from './ScoreRecovery';
import Slots from './Slots';
import {help} from './text';
import type {Recovery} from './useRecovery';
import type {Shortcuts as Keys} from './useShortcuts';

function Shortcuts({keys:{on,turn,bindings,bind,everywhere}}:{keys:Keys}) {
  return <Fold title="Shortcuts">
    <label className="flex items-center gap-2 font-semibold"><input className="size-4" type="checkbox" checked={on} onChange={e=>turn(e.target.checked)}/>Use in this window</label>
    {Object.entries(bindings).map(([k,v])=><label className="flex items-center justify-between gap-3" key={k}>{actions[k]??k}<NativeSelect className="w-24" value={v} onChange={e=>bind(k,e.target.value)}>{Array.from({length:12},(_,i)=>'F'+(i+1)).map(f=><option disabled={Object.values(bindings).includes(f)&&v!==f} key={f}>{f}</option>)}</NativeSelect></label>)}
    {everywhere.here&&<GlobalKeys keys={everywhere} actions={actions}/>}
  </Fold>;
}

/** What is set up once for a match. */
export default function SetupPanel({desk:{match,out:{game,program},feed,disabled,secret,dock,send},open,recovery,keys}:{desk:DeskData;open:boolean;recovery:Recovery;keys:Keys}) {
  return <>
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
    <Fold title="Fixed observer keys"><Slots match={match} game={game} station={!!feed?.health?.station?.app} left={!!feed?.health?.keysLeft} disabled={disabled} secret={secret}/></Fold>
    <Shortcuts keys={keys}/>
    {match.id!==demoMatch&&<Fold title="Recording">{open&&<><Recording match={match.id} disabled={disabled} secret={secret}/>
      {!dock&&<RecordingPicker disabled={disabled} secret={secret}/>}</>}</Fold>}
    <ScoreRecovery match={match} disabled={disabled} recovery={recovery}/>
    <div className="flex flex-wrap gap-2 border-t pt-3">
      <Button asChild variant="outline" size="sm"><Link to={'/admin/matches/'+match.id+'/history'} target="_blank">History</Link></Button><Button asChild variant="outline" size="sm"><Link to="/admin/cameras" target="_blank">Cameras</Link></Button>
    </div>
  </>;
}
