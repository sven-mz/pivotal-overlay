import { motion, AnimatePresence } from 'framer-motion';
import type { Kill } from '../../hooks/useKillFeed';
import { getEquipmentIconUrl, DEATHNOTICE_ICONS } from '../../utils/overlay';
import { SERVER_URL } from '../../config';

interface KillFeedProps {
  kills: Kill[];
  settings: Record<string,string>;
  /** Name of the spectated player. Their kills get a red outline, their death a red row, as in CS2. */
  spectating?: string;
}

const icon = (src: string, alt: string, height = 22) =>
  <img src={`${SERVER_URL}${src}`} alt={alt} className="w-auto object-contain flex-none" style={{ height }} />;

/** Kill feed in the style of CS2: compact translucent rows, newest at the bottom, icons between the names. */
export default function KillFeed({ kills, settings, spectating }: KillFeedProps) {
  const color = (team?: 'CT' | 'T') => team === 'CT' ? settings?.ct_color || '#3b82f6' : settings?.t_color || '#f97316';
  const name = (text: string, team?: 'CT' | 'T') =>
    <span className="truncate max-w-[200px]" style={{ color: color(team) }}>{text}</span>;

  return (
    <div className="flex flex-col items-end gap-[4px] text-[21px] font-bold leading-none" style={{ textShadow: '0 1px 2px rgba(0,0,0,.6)' }}>
      <AnimatePresence initial={false}>
        {kills.map((kill) => {
          const own = !!spectating && kill.killerName === spectating;
          const died = !!spectating && kill.victimName === spectating;
          return (
            <motion.div
              key={kill.id}
              layout
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.4 } }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="h-[38px] px-[10px] rounded-[3px] flex items-center gap-[8px] whitespace-nowrap"
              style={{
                background: died ? 'rgba(150,10,10,.72)' : 'rgba(0,0,0,.62)',
                boxShadow: own ? 'inset 0 0 0 2px #e3241b' : undefined,
              }}
            >
              {kill.blind && icon(DEATHNOTICE_ICONS.blind_kill, 'Blind', 24)}
              {name(kill.killerName, kill.killerTeam)}
              {kill.assistName && <>
                <span className="text-white">+</span>
                {name(kill.assistName, kill.assistTeam)}
              </>}
              <span className="flex items-center gap-[4px] flex-none px-[2px]">
                {kill.weapon
                  ? icon(getEquipmentIconUrl(kill.weapon), kill.weapon)
                  : <svg width="26" height="16" viewBox="0 0 20 12" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Kill">
                      <path d="M2 6h14" /><path d="M12 2l4 4-4 4" />
                    </svg>}
                {kill.smoke && icon(DEATHNOTICE_ICONS.smoke_kill, 'Through smoke', 24)}
                {kill.headshot && icon(DEATHNOTICE_ICONS.headshot, 'Headshot', 24)}
              </span>
              {name(kill.victimName, kill.victimTeam)}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
