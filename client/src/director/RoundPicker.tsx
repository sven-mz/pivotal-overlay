import {useEffect,useState} from 'react';
import {NativeSelect} from '@/components/ui/native-select';
import {highlights,type HighlightRound} from '@/lib/highlights';
import {mapName} from '@/lib/match';
import {retry} from '@/lib/retry';
import api from '@/services/api';
import type {MapRow} from './Scenes';

/** The rounds of the match that have a replay, the latest first, with what was special about them. `moment` changes when there may be new ones. */
export default function RoundPicker({match,maps,value,onChange,moment}:{match:string;maps:MapRow[];value:string;onChange:(round:string)=>void;moment:string}){
  const [rounds,set]=useState<(HighlightRound&{replay:boolean})[]>([]);
  useEffect(()=>retry(()=>api.get('/history/'+match),r=>set(r.data)),[match,moment]);
  const filmed=rounds.filter(r=>r.replay),best=highlights(filmed);
  return <NativeSelect value={value} onChange={e=>onChange(e.target.value)}>
    <option value="">Best of the last half</option>
    {[...new Set(filmed.map(r=>r.map))].reverse().map(map=><optgroup key={map} label={maps.find(m=>m.map_name===map)?.map_display_name||mapName(map)}>
      {filmed.filter(r=>r.map===map).reverse().map(r=><option key={r.n} value={map+'/'+r.n}>
        {['Round '+r.n,...best.filter(h=>h.map===map&&h.n===r.n).map(h=>h.name+' '+h.what)].join(', ')}</option>)}
    </optgroup>)}
  </NativeSelect>;
}
