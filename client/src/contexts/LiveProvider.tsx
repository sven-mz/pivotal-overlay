import {useCallback,useEffect,useMemo,useState,type ReactNode} from 'react';
import {useMatch,useNavigate} from 'react-router-dom';
import api,{matchesApi} from '@/services/api';
import {lastCompleted,upcomingOf} from '@/lib/dates';
import type {Match} from '@/types/catalog';
import {LiveContext} from './LiveContext';

/** The show goes on after the last round, so the match stays at hand while anyone can still see it. */
async function stillOnAir(matches:Match[]) {
  const last=matches.some(m=>m.status==='live')?undefined:lastCompleted(matches);
  if(!last)return;
  try {
    const [{data:shown},{data:health}]=await Promise.all([api.get<{id:string|null}>('/current',{timeout:2500}),api.get<{outputs:number}>('/diagnostics/'+last.id,{timeout:2500})]);
    if(shown.id===last.id||health.outputs>0)return last.id;
  } catch {/* The next round of loading asks again. */}
}

export function LiveProvider({children}:{children:ReactNode}) {
  const navigate = useNavigate();
  const route = useMatch('/director/console/:matchId');
  const directing = route?.params.matchId;
  const [matches,setMatches] = useState<Match[]>([]);
  const [status,setStatus] = useState({loaded:false,server:true});
  const [onAir,setOnAir] = useState<string>();
  const [selected,select] = useState('');
  const [revision,bump] = useState(0);
  const refresh = useCallback(()=>bump(n=>n+1),[]);

  useEffect(()=>{
    let active = true, asked = 0, shown = 0;
    async function load() {
      // An answer that was overtaken by a later one is old.
      const turn = ++asked;
      try {
        const {data} = await matchesApi.getAll();
        const over = await stillOnAir(data);
        if (active && turn>shown) {shown=turn;setMatches(data);setOnAir(over);setStatus({loaded:true,server:true});}
      } catch {if (active && turn>shown) setStatus(s=>({...s,server:false}));}
    }
    load();
    const timer = window.setInterval(load,5000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[revision]);

  const value = useMemo(()=>{
    const live = matches.filter(m=>m.status==='live');
    const at = (id?:string)=>live.findIndex(m=>m.id===id);
    const index = Math.max(0,at(directing)>=0?at(directing):at(selected));
    function step(by:number) {
      const target = live[(index+by+live.length)%live.length];
      if (!target) return;
      select(target.id);
      if (directing) navigate('/director/console/'+target.id);
    }
    return {matches,...status,live,current:live[index],index,ended:matches.find(m=>m.id===onAir),next:upcomingOf(matches)[0],step,refresh};
  },[matches,onAir,status,selected,directing,navigate,refresh]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}
