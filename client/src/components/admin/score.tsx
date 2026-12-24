import type { CS2GameState } from '@/types/gamestate'
import type { Match } from '@/types/catalog'
import { useBomb } from '@/huds/pivotal-one/useBomb'
import { board, clock, moment } from '@/lib/board'
import { ink, mapName, rulesOf, scoreOf, sideColors } from '@/lib/match'
import { cn } from '@/lib/utils'
import { TeamLogo } from './page'

/** Both numbers in the colors of the sides. `series` replaces the rounds, for example with the maps won. */
export function Score({ match, game, series, className }: { match: Match; game: CS2GameState | null; series?: string; className?: string }) {
  const score = scoreOf(game), colors = sideColors(match, game)
  if (!series && !score) return <span className="px-1 text-lg font-normal text-muted-foreground">vs</span>
  return (
    <span className={cn('font-display font-extrabold whitespace-nowrap tabular-nums', className)}>
      {series ?? (score && <><span style={ink(colors[0])}>{score.first}</span> : <span style={ink(colors[1])}>{score.second}</span></>)}
    </span>
  )
}

/** The two teams with their score, as large as a title. */
export function BigScore({ as: Title = 'h2', match, game, series }: { as?: 'h1' | 'h2'; match: Match; game: CS2GameState | null; series?: string }) {
  return (
    <Title className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 min-h-[52px] text-[28px] leading-9 font-bold max-sm:gap-x-2 max-sm:text-lg max-sm:[&_img]:!size-8">
      <TeamLogo url={match.team1_logo_url} size={48} /><span className="min-w-0 break-words">{match.team1_name}</span>
      <Score match={match} game={game} series={series} className="px-0.5 text-[52px] leading-[52px] max-sm:text-[36px] max-sm:leading-9" />
      <span className="min-w-0 break-words">{match.team2_name}</span><TeamLogo url={match.team2_logo_url} size={48} />
    </Title>
  )
}

/** "Mirage, round 13, 5 against 5 with 1:23 left". Without `fresh` data nobody knows what happens right now, and a frozen clock would mislead. */
export function Moment({ match, game, fresh }: { match: Match; game: CS2GameState | null; fresh: boolean }) {
  const { known } = useBomb(game)
  const map = game?.map
  if (!game || !map) return <p className="text-muted-foreground">Waiting for game data</p>
  const over = map.phase === 'gameover', now = fresh || over ? moment(game, [match.team1_name, match.team2_name], rulesOf(match), known) : undefined
  const teams = board(game)
  const plain = now?.text === 'Round live'
  return (
    <p className="text-muted-foreground">
      {mapName(map.name)}{map.phase !== 'warmup' && !over && `, round ${map.round + 1}`}
      {now && map.phase === 'live' && `, ${teams[0].alive} against ${teams[1].alive}`}
      {now && (plain
        ? now.left != null && <> with <strong className="font-semibold text-foreground tabular-nums">{clock(now.left)}</strong> left</>
        : <>, <strong className={cn('font-semibold', now.bomb ? 'text-warning' : 'text-foreground')}>{now.text}{now.left != null && <span className="ml-2 tabular-nums">{clock(now.left)}</span>}</strong></>)}
    </p>
  )
}
