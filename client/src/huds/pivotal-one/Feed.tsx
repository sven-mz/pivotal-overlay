import type {CSSProperties} from 'react';
import {AnimatePresence,motion} from 'framer-motion';
import type {Kill} from '@/hooks/useKillFeed';
import {SERVER_URL} from '@/config';
import {DEATHNOTICE_ICONS,formatWeaponName,getEquipmentIconUrl} from '@/utils/overlay';
import {sideColors} from './mint';

/** Kill feed, newest at the bottom. The kills of the watched player are mint, their own death is red. */
export default function Feed({kills,settings,spectating}:{kills:Kill[];settings:Record<string,string>;spectating?:string}){
  const name=(text:string,team?:string)=><b style={sideColors(team==='CT'?settings.ct_color:settings.t_color) as CSSProperties}>{text}</b>;
  return <div className="po-feed"><AnimatePresence initial={false}>
    {kills.map(k=><motion.div key={k.id} layout initial={{opacity:0,x:24}} animate={{opacity:1,x:0}} exit={{opacity:0,transition:{duration:.4}}} transition={{duration:.18,ease:'easeOut'}}
      className={'po-kill'+(spectating&&k.victimName===spectating?' died':spectating&&k.killerName===spectating?' own':'')}>
      {k.blind&&<img src={SERVER_URL+DEATHNOTICE_ICONS.blind_kill} alt="Blind"/>}
      {name(k.killerName,k.killerTeam)}
      {k.assistName&&<>+{name(k.assistName,k.assistTeam)}</>}
      {k.weapon?<img src={SERVER_URL+getEquipmentIconUrl(k.weapon)} alt={formatWeaponName('weapon_'+k.weapon.replace(/^weapon_/,''))}/>:
        <svg width="26" height="16" viewBox="0 0 20 12" fill="none" stroke="currentColor" strokeWidth="2" aria-label="Kill"><path d="M2 6h14M12 2l4 4-4 4"/></svg>}
      {k.smoke&&<img src={SERVER_URL+DEATHNOTICE_ICONS.smoke_kill} alt="Through smoke"/>}
      {k.headshot&&<img src={SERVER_URL+DEATHNOTICE_ICONS.headshot} alt="Headshot"/>}
      {name(k.victimName,k.victimTeam)}
    </motion.div>)}
  </AnimatePresence></div>;
}
