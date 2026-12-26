import type {ReactNode} from 'react';
import {Segmented} from '@/components/admin/page';
import {Button} from '@/components/ui/button';
import {cn} from '@/lib/utils';
import type {Air,DeskData} from './deskData';
import {scenes} from './program';
import {clock} from './text';
import type {Commands} from './useCommands';

const modeHelp={manual:['You run the show.','Nothing changes until you cut.'],assist:['Assist suggests scenes.','You put them on air.'],auto:['Auto follows the match.','']};

/** The mode of the show, what goes on, and the buttons that count at once. */
export default function ShowControls({desk:{out,disabled,send},air:{shown,held,ends},commands,hint}:{desk:DeskData;air:Air;commands:Commands;/** The key of an action. */hint:(action:string)=>ReactNode}) {
  const {program,situation,suggestion,focused,stale}=out,{rundown}=commands;
  return <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
    <div className="w-full @md:w-60"><Segmented label="Show mode" value={program.mode} disabled={disabled} onChange={commands.change}
      options={[{value:'auto',name:'Auto'},{value:'assist',name:'Assist'},{value:'manual',name:'Manual'}]}/></div>
    {/* The buttons stay where they are, whatever happens in the match. */}
    <div role="status" className="flex min-h-(--control) min-w-0 flex-1 basis-full flex-wrap items-center gap-x-3 gap-y-1 @lg:basis-56">
      {situation?<>
        <strong className="font-semibold">{situation.label}, {situation.solo?.name || (situation.left[0].name+' vs '+situation.right[0].name)}</strong>
        <Button disabled={disabled||program.clear||stale||out.scene!=='game'} onClick={()=>send({focus:!focused})}>{focused?'Return to HUD':'Show clutch'}</Button>
        {program.override?.round===situation.round&&<Button variant="outline" disabled={disabled} onClick={()=>send({focus:null})}>Automatic</Button>}
      </>:program.mode==='assist'&&suggestion&&suggestion!==out.scene&&!program.clear?<>
        <span className="text-muted-foreground">Suggested</span><Button variant="outline" className="border-preview text-preview-ink" onClick={()=>commands.suggest(suggestion)}>{scenes[suggestion]}</Button>
      </>:<p className="min-w-0"><strong className={cn('font-semibold',(program.clear||held)&&'text-warning')}>{program.clear?'Graphics are cleared.':held?'You hold '+scenes[held]:modeHelp[program.mode][0]}</strong>{' '}
        <span className="text-muted-foreground">{program.clear?'Viewers see the game only.':held?ends?`for ${clock(ends)}.`:program.mode==='auto'?'until the next round.':'until you release it.':modeHelp[program.mode][1]}</span></p>}
    </div>
    {program.mode==='manual'&&<Button className="max-w-72 min-w-36 max-@lg:flex-1" disabled={disabled||!rundown.length} onClick={commands.next}><span className="truncate">{rundown.length?'Next: '+scenes[rundown[0].scene]:'Next'}</span> {hint('next')}</Button>}
    <Button variant="outline" className={cn('min-w-36 max-@lg:flex-1',held&&'border-warning text-warning')} disabled={disabled||program.clear||!held&&(program.mode==='manual'||!shown)}
      onClick={held?commands.release:commands.hold}>{held?program.mode==='auto'?'Resume auto':'Release':'Hold this scene'} {held&&hint('return')}</Button>
    <Button variant={program.clear?'default':'destructive'} className="min-w-36 max-@lg:flex-1" disabled={disabled} onClick={commands.clear}>{program.clear?'Restore graphics':'Clear graphics'} {hint('clear')}</Button>
  </div>;
}
