import {Link} from 'react-router-dom';
import {cn} from '@/lib/utils';
import type {DeskData} from './deskData';
import {Toggle} from './fields';
import {layerGroups} from './program';
import {help} from './text';

/** Switches the layers of the game HUD on and off. */
export default function LayerSettings({desk:{match,out:{program},fixed,disabled,dock,send}}:{desk:DeskData}) {
  return <>
    <h2 className="mb-1.5 font-bold">HUD layers</h2>
    <p className={cn(help,'mb-1.5')}>For this match only.{fixed.length>0&&<> Grayed out ones are off for every match with this HUD. Change them under <Link className="underline" to="/admin/huds" target={dock?'_blank':undefined}>Broadcast, HUD</Link>.</>} To show one for a few seconds, pick it under In-game.</p>
    {layerGroups(match.hud_component).map(g=><fieldset key={g.name} className="mt-3 min-w-0">
      <legend className="mb-1 text-[13px] font-semibold text-muted-foreground">{g.name}</legend>
      {g.layers.map(([k,name])=><Toggle key={k} label={name} checked={!program.hidden.includes(k)&&!fixed.includes(k)} disabled={disabled||fixed.includes(k)}
        onChange={on=>send({hide:{[k]:!on},show:{[k]:0}})}/>)}
    </fieldset>)}
  </>;
}
