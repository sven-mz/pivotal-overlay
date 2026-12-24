import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Menu } from 'lucide-react'
import { useSidebar } from '@/components/ui/sidebar-context'
import { useLive } from '@/contexts/LiveContext'
import { dataStatus, useHealth, useHealths } from '@/director/useHealth'
import { useGameState } from '@/hooks/useGameState'
import { formatMatchDate } from '@/lib/dates'
import { matchName } from '@/lib/match'
import type { Match } from '@/types/catalog'
import { TeamLogo } from './page'
import { Score } from './score'
import { StatusLight, type Tone } from './status'

type Fact = { tone: Tone; text: string }
const offline: Fact = { tone: 'bad', text: 'Server offline' }
const outputs = (n = 0): Fact => n ? { tone: 'ok', text: `${n} output${n === 1 ? '' : 's'} connected` } : { tone: 'bad', text: 'Not open in OBS' }

function Frame({ children, facts }: { children: ReactNode; facts: Fact[] }) {
  const { setOpenMobile } = useSidebar()
  return (
    <header className="flex min-h-[57px] shrink-0 flex-wrap items-center gap-x-3.5 gap-y-1 border-b bg-card px-6 py-2 max-sm:px-4">
      <button className="-ml-2 grid size-10 place-items-center md:hidden" aria-label="Open menu" onClick={() => setOpenMobile(true)}><Menu className="size-5" /></button>
      {children}
      <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1">
        {facts.map(({ tone, text }) => <StatusLight key={text} tone={tone} className={tone === 'ok' ? '[&>span]:font-normal [&>span]:text-muted-foreground' : ''}>{text}</StatusLight>)}
      </div>
    </header>
  )
}

const Chip = ({ children }: { children: ReactNode }) => <span className="rounded-[5px] bg-live px-2.5 py-0.5 text-sm font-bold whitespace-nowrap text-live-foreground">{children}</span>

function OneLive({ match }: { match: Match }) {
  const { server } = useLive()
  const { gameState: game } = useGameState(match.id)
  const health = useHealth(match.id)?.health
  const data = dataStatus(health, game)
  return (
    <Frame facts={server ? [{ tone: data.ok ? 'ok' : 'bad', text: 'Game data ' + data.text.toLowerCase() }, ...(health ? [outputs(health.outputs)] : [])] : [offline]}>
      <Chip>Live</Chip>
      <Link to={`/admin/matches/${match.id}/live`} aria-label={'Live view of ' + matchName(match)} className="flex flex-wrap items-center gap-x-2.5 rounded-sm font-semibold hover:text-accent-foreground">
        <TeamLogo url={match.team1_logo_url} size={24} />{match.team1_name}
        <Score match={match} game={game} className="text-xl leading-6" />
        {match.team2_name}<TeamLogo url={match.team2_logo_url} size={24} />
      </Link>
    </Frame>
  )
}

/** With several matches on air only the sum is of use here. The dashboard lists them. */
function ManyLive({ live }: { live: Match[] }) {
  const { server } = useLive()
  const health = useHealths(live.map((m) => m.id))
  const known = live.flatMap((m) => health[m.id] ?? [])
  const silent = known.filter((h) => h.held || h.age === null || h.age > 6000).length
  const closed = known.filter((h) => !h.outputs).length
  return (
    <Frame facts={!server ? [offline] : !known.length ? [] : [
      silent ? { tone: 'bad', text: `${silent} match${silent === 1 ? '' : 'es'} without game data` } : { tone: 'ok', text: 'Game data for all' },
      closed ? { tone: 'bad', text: closed + ' not open in OBS' } : outputs(known.reduce((n, h) => n + h.outputs, 0)),
    ]}>
      <Link to="/admin/dashboard" className="rounded-[5px]"><Chip>{live.length} live</Chip></Link>
    </Frame>
  )
}

function IdleBar() {
  const { ended, next, server, loaded } = useLive()
  const health = useHealth(ended?.id)?.health
  return (
    <Frame facts={!server ? [offline] : [{ tone: 'ok', text: 'Server online' }, ...(ended && health?.outputs ? [outputs(health.outputs)] : [])]}>
      <span className="font-semibold">{ended ? 'Match over' : loaded ? 'Nothing live' : server ? 'Loading' : ''}</span>
      {ended && <Link to={'/director/console/' + ended.id} aria-label={'Open ' + matchName(ended) + ' in Director'} className="font-semibold hover:text-accent-foreground">{matchName(ended)}</Link>}
      {next && (
        <span className="text-muted-foreground">Next: <Link to={`/admin/matches/${next.id}/edit`} className="font-semibold text-foreground hover:text-accent-foreground">{matchName(next)}</Link>
          {next.match_date && ', ' + formatMatchDate(next.match_date)}</span>
      )}
    </Frame>
  )
}

export function OnAirBar() {
  const { live } = useLive()
  return live.length > 1 ? <ManyLive live={live} /> : live[0] ? <OneLive key={live[0].id} match={live[0]} /> : <IdleBar />
}
