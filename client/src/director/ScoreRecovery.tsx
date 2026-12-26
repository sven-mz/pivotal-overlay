import {ConfirmDialog} from '@/components/admin/page';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {dataPath} from '@/config';
import type {Match} from '@/types/catalog';
import {Field,Fold} from './fields';
import {help} from './text';
import type {Recovery} from './useRecovery';

export default function ScoreRecovery({match,disabled,recovery:{last,a,b,valid,ask,type}}:{match:Match;disabled:boolean;recovery:Recovery}) {
  return <Fold title="Score recovery">
    <p className={help}>Changes pause incoming scores. Resume only after the game matches the restored score. A reset or restore cannot be undone, so the server first saves a copy in {dataPath('backups')}.</p>
    {last?.status==='completed'&&<Button variant="outline" disabled={disabled} onClick={()=>ask('reopen')}>Reopen map</Button>}
    {last&&<><strong>{last.map_display_name}</strong><div className="grid grid-cols-2 gap-2">
      <Field label={match.team1_name}><Input min="0" max="999" type="number" value={a} onChange={e=>type({a:e.target.value})}/></Field>
      <Field label={match.team2_name}><Input min="0" max="999" type="number" value={b} onChange={e=>type({b:e.target.value})}/></Field>
    </div><Button variant="outline" disabled={disabled||!valid} onClick={()=>ask('restore')}>Restore latest map</Button></>}
    <Button variant="destructive" disabled={disabled} onClick={()=>ask('reset')}>Reset series</Button>
  </Fold>;
}

/** Asks before a score is changed. */
export function RecoveryDialogs({match,recovery:{last,offer,asking,close,run}}:{match:Match;recovery:Recovery}) {
  return <>
    <ConfirmDialog open={asking==='reset'} onOpenChange={close} title="Reset this series?" action="Reset series" onConfirm={()=>run('reset')}>
      Erases all scores, results and round history for {match.team1_name} vs {match.team2_name}. The veto is kept and incoming scores pause.</ConfirmDialog>
    <ConfirmDialog open={asking==='restore'} onOpenChange={close} title={`Reopen ${offer.name} at ${offer.a} : ${offer.b}?`} action="Restore map" onConfirm={()=>run('restore')}>
      Later rounds and final results are removed. Incoming scores pause.</ConfirmDialog>
    <ConfirmDialog open={asking==='reopen'} onOpenChange={close} title={`Reopen ${last?.map_display_name}?`} action="Reopen map" onConfirm={()=>run('reopen')}>
      Its result is removed and the match is live again. The score then follows CS2 on its own. Load the round in CS2 first.</ConfirmDialog>
  </>;
}
