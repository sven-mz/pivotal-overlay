import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import type { CS2GameState } from '@/types/gamestate'
import type { Match, MatchMap } from '@/types/catalog'
import { Button } from '@/components/ui/button'
import { seriesOf } from '@/lib/board'
import { formatMatchDate } from '@/lib/dates'
import { bestOf, listPath } from '@/lib/match'
import { retry } from '@/lib/retry'
import { cn } from '@/lib/utils'
import { matchMapsApi } from '@/services/api'
import { BackLink } from './page'
import { BigScore, Moment } from './score'

const tabs = [['live', 'Live view'], ['players', 'Players'], ['history', 'History']] as const

/** Score and tabs of the pages that follow one match. A completed match shows the result of its series. */
export function MatchHeader({ match, game, fresh, revision, children }: { match: Match; game: CS2GameState | null; fresh: boolean; /** Another number loads the result again. */ revision: number; children?: ReactNode }) {
  const [maps, setMaps] = useState<MatchMap[]>()
  const done = match.status === 'completed'
  useEffect(() => done ? retry(() => matchMapsApi.getAll(match.id), ({ data }) => setMaps(data)) : undefined, [match.id, done, revision])
  const series = maps && seriesOf(maps)
  const result = !series?.maps.length ? undefined : match.format === 'BO1' ? series.maps[0].score : series.wins.join(' : ')
  return (
    <header className="-mb-6 flex flex-col gap-4">
      <div>
        <BackLink to={listPath(match)} />
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <BigScore as="h1" match={match} game={done ? null : game} series={done ? result : undefined} />
            {match.status === 'live' ? <Moment match={match} game={game} fresh={fresh} />
              : <p className="text-muted-foreground">{[bestOf(match.format), match.tournament_name, match.match_date && formatMatchDate(match.match_date)].filter(Boolean).join(', ')}</p>}
          </div>
          <div className="flex flex-wrap gap-2.5">
            {children}
            <Button asChild variant="outline"><Link to={`/admin/matches/${match.id}/edit`}>Edit match</Link></Button>
            <Button asChild><Link to={'/director/console/' + match.id}>Open Director</Link></Button>
          </div>
        </div>
      </div>
      <nav aria-label="Match" className="flex gap-7">
        {tabs.map(([path, name]) => (
          <NavLink key={path} to={`/admin/matches/${match.id}/${path}`} replace
            className={({ isActive }) => cn('flex h-10 items-center border-b-[3px] font-semibold', isActive ? 'border-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {name}
          </NavLink>
        ))}
      </nav>
    </header>
  )
}
