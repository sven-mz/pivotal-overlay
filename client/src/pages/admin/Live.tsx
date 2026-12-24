import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Bomb, Clock, Eye, Scissors, Skull, type LucideIcon } from 'lucide-react';
import type { CS2GameState } from '@/types/gamestate';
import type { Match, MatchMap } from '@/types/catalog';
import { MatchHeader } from '@/components/admin/match-header';
import { Connections } from '@/components/admin/match-tools';
import { Band, EmptyBand, TeamLogo } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { SERVER_URL } from '@/config';
import { dataStatus, useHealth } from '@/director/useHealth';
import { useDeleted } from '@/hooks/useDeleted';
import { useGameState } from '@/hooks/useGameState';
import { board, roundHalves, type BoardPlayer, type BoardTeam, type Ending } from '@/lib/board';
import { bestOf, ink, mapName, rulesOf, scoreOf, sideColors } from '@/lib/match';
import { isOutage, retry } from '@/lib/retry';
import { cn } from '@/lib/utils';
import { matchesApi, matchMapsApi } from '@/services/api';
import { formatWeaponName, getEquipmentIconUrl } from '@/utils/overlay';

const endings: Record<Ending, { icon: LucideIcon; text: string }> = {
  elimination: { icon: Skull, text: 'by elimination' },
  bomb: { icon: Bomb, text: 'by the bomb' },
  defuse: { icon: Scissors, text: 'by defusing' },
  time: { icon: Clock, text: 'on time' },
};
const money = (n: number) => '$' + n.toLocaleString('en-US');
const sideName = { CT: 'Counter-terrorists', T: 'Terrorists' };

function PlayerRow({ p, color }: { p: BoardPlayer; color: string }) {
  return (
    <TableRow className={cn(!p.alive && 'text-muted-foreground')}>
      <TableCell>
        <div className="flex items-center gap-1.5">
          <span className={cn('truncate', p.alive && 'font-semibold')}>{p.name}</span>
          {p.watched && <Eye role="img" aria-label="On camera" className="size-3.5 shrink-0" />}
          {p.alive && p.bomb && <Bomb role="img" aria-label="Has the bomb" className="size-3.5 shrink-0 text-warning" />}
          {p.alive && p.kit && <Scissors role="img" aria-label="Has a defuse kit" className="size-3.5 shrink-0" />}
        </div>
      </TableCell>
      <TableCell>
        {p.alive ? (
          <div className="flex items-center gap-2" title={p.armor ? `${p.armor} armor${p.helmet ? ' and helmet' : ''}` : 'No armor'}>
            <span className="w-7 text-right font-semibold">{p.health}</span>
            <span aria-hidden className="h-1.5 w-12 overflow-hidden rounded-full bg-border"><span className="block h-full" style={{ width: Math.min(100, p.health) + '%', background: color }} /></span>
          </div>
        ) : 'Dead'}
      </TableCell>
      <TableCell>{p.alive && p.weapon && <img key={p.weapon} className="h-4 max-w-full object-contain object-left in-data-[theme=light]:brightness-0" alt={formatWeaponName(p.weapon)} title={formatWeaponName(p.weapon)} src={SERVER_URL + getEquipmentIconUrl(p.weapon)} />}</TableCell>
      <TableCell className="text-right">{p.money == null ? '–' : money(p.money)}</TableCell>
      <TableCell className="text-right font-semibold">{p.kills}</TableCell>
      <TableCell className="text-right">{p.deaths}</TableCell>
      <TableCell className="text-right">{p.assists}</TableCell>
      <TableCell className="text-right font-semibold">{p.adr ?? '–'}</TableCell>
      <TableCell className="text-right">{p.kast == null ? '–' : p.kast + '%'}</TableCell>
    </TableRow>
  );
}

function TeamBoard({ team, name, logo, color }: { team: BoardTeam; name: string; logo?: string; color: string }) {
  return (
    <section aria-label={name} className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pb-1">
        <TeamLogo url={logo} size={28} />
        <h2 className="text-lg font-semibold" style={ink(color)}>{name}</h2>
        <span className="text-muted-foreground">{sideName[team.side]}</span>
        <span className="ml-auto text-muted-foreground">{[`${team.alive} alive`, money(team.equipment) + ' equipment', team.timeouts != null && `${team.timeouts} timeout${team.timeouts === 1 ? '' : 's'} left`].filter(Boolean).join(', ')}</span>
      </div>
      <Table className="min-w-[530px] table-fixed tabular-nums [&_td]:h-[39px] [&_td]:px-1.5 [&_td]:py-1 [&_th]:px-1.5">
        <TableHeader><TableRow>
          <TableHead className="w-[23%]">Player</TableHead><TableHead className="w-[19%]">Health</TableHead><TableHead className="w-[13%]">Weapon</TableHead><TableHead className="w-[11%] text-right">Money</TableHead>
          {['K', 'D', 'A'].map((k, i) => <TableHead key={k} className="w-[6%] text-right" title={['Kills', 'Deaths', 'Assists'][i]}>{k}</TableHead>)}
          <TableHead className="w-[7%] text-right" title="Average damage per round">ADR</TableHead><TableHead className="w-[9%] text-right" title="Rounds with a kill, an assist, survived or traded">KAST</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {team.players.map((p) => <PlayerRow key={p.id} p={p} color={color} />)}
          {!team.players.length && <TableRow><TableCell colSpan={9} className="py-6 text-center text-muted-foreground">No players in the game data</TableCell></TableRow>}
        </TableBody>
      </Table>
    </section>
  );
}

function Rounds({ game, rules, startedAs, names, colors }: { game: CS2GameState; rules: { reg: number; half: number }; startedAs: 'CT' | 'T'; names: string[]; colors: string[] }) {
  const map = game.map!;
  return (
    <section aria-label="Rounds" className="min-w-0">
      <h2 className="pb-3 font-semibold">Rounds</h2>
      <div className="flex gap-3 overflow-x-auto pb-1">
        <div aria-hidden className="grid shrink-0 grid-rows-[20px_20px_16px] items-center gap-1 font-semibold">{names.map((n, i) => <span key={i} style={ink(colors[i])}>{n}</span>)}</div>
        {roundHalves(map, startedAs, rules).map((half, h) => (
          <ol key={h} aria-label={h < 2 ? (h ? 'Second half' : 'First half') : `Overtime ${Math.floor(h / 2)}, ${h % 2 ? 'second' : 'first'} half`} className={cn('flex shrink-0 gap-1', h > 0 && 'border-l pl-3')}>
            {half.map((r) => {
              const end = r.ending && endings[r.ending], Icon = end?.icon;
              const text = r.winner == null ? `Round ${r.n}` : `Round ${r.n}: ${names[r.winner]}${end ? ' ' + end.text : ''}`;
              const now = r.winner == null && r.n === map.round + 1 && map.phase !== 'gameover';
              return (
                <li key={r.n} title={text} className="grid w-[22px] grid-rows-[20px_20px_16px] gap-1">
                  <span className="sr-only">{text}</span>
                  {[0, 1].map((i) => (
                    <span key={i} aria-hidden className="grid place-items-center rounded-sm bg-border text-[#0b211b]" style={r.winner === i ? { background: colors[i] } : undefined}>
                      {r.winner === i && Icon && <Icon className="size-3.5" />}
                    </span>
                  ))}
                  <span aria-hidden className={cn('text-center text-xs leading-4', now ? 'font-bold text-foreground underline' : 'text-muted-foreground')}>{r.n}</span>
                </li>
              );
            })}
          </ol>
        ))}
      </div>
    </section>
  );
}

/** The maps of the series in playing order. Those the veto has not settled yet are missing. */
function Maps({ match, maps, game }: { match: Match; maps: MatchMap[]; game: CS2GameState | null }) {
  const played = maps.filter((m) => m.map_name && m.veto_type !== 'ban');
  const done = match.status === 'completed';
  const missing = done ? 0 : Math.max(0, Number(match.format.replace(/\D/g, '')) - played.length);
  const wins = [1, 2].map((n) => maps.filter((m) => m.winner_team === n).length);
  const row = 'flex h-[39px] items-center gap-3 border-t';
  return (
    <section aria-label="Maps" className="min-w-0">
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2 pb-3">
        <h2 className="mr-auto font-semibold">{bestOf(match.format)}{match.format !== 'BO1' && `, ${wins[0]} : ${wins[1]} in maps`}</h2>
        {!!missing && <><span className="text-warning">{missing} map{missing === 1 ? '' : 's'} missing</span><Button asChild variant="outline" size="sm"><Link to={`/admin/matches/${match.id}/edit`}>Set veto</Link></Button></>}
      </div>
      <ol>
        {played.map((m, i) => {
          const current = !done && (m.status === 'live' || (m.map_name === game?.map?.name && m.status !== 'completed'));
          const score = current ? scoreOf(game) : undefined;
          return (
            <li key={m.id} className={row}><span className="w-14 text-muted-foreground">Map {i + 1}</span>
              <span className={cn('flex-1', current && 'font-semibold')}>{m.map_display_name || mapName(m.map_name)}{current && ', being played'}</span>
              <span className="font-semibold tabular-nums">{m.status === 'completed' ? `${m.team1_score} : ${m.team2_score}` : score && `${score.first} : ${score.second}`}</span></li>
          );
        })}
        {Array.from({ length: missing }, (_, i) => <li key={i} className={cn(row, 'text-muted-foreground')}><span className="w-14">Map {played.length + i + 1}</span>Not set</li>)}
      </ol>
    </section>
  );
}

/** Scoreboard of a match for the crew. Nothing here changes the overlay. */
export default function Live() {
  const { id = '' } = useParams();
  const { gameState: game, revision } = useGameState(id);
  const health = useHealth(id)?.health;
  const [match, setMatch] = useState<Match>();
  const [missing, lose] = useState(false);
  const gone = useDeleted(id) || missing;
  const [maps, setMaps] = useState<MatchMap[]>([]);
  const map = game?.map;
  useEffect(() => retry(() => Promise.all([matchesApi.getOne(id), matchMapsApi.getAll(id)]),
    ([m, rows]) => { setMatch(m.data); setMaps(rows.data); }, (e) => lose(!isOutage(e))), [id, revision, map?.name, map?.phase]);

  if (!match || gone) return <p className="text-muted-foreground">{gone ? <>This match no longer exists. <Link className="underline" to="/admin/matches">Go to matches</Link></> : 'Loading match'}</p>;
  const names = [match.team1_name, match.team2_name];
  const colors = sideColors(match, game), logos = [match.team1_logo_url, match.team2_logo_url];
  const teams = game && map ? board(game) : undefined;
  const status = dataStatus(health, game);
  const done = match.status === 'completed';

  return (
    <>
      <MatchHeader match={match} game={game} fresh={status.ok} revision={revision} />
      {teams && map ? (
        <Band>
          {!status.ok && !done && <p role="status" className="mb-4 text-warning">Game data: {status.text}. The numbers below may be old.</p>}
          {health?.warning && !done && <p role="status" className="mb-4 text-warning">{health.warning}</p>}
          <div className="grid items-start gap-x-14 gap-y-7 xl:grid-cols-2">{teams.map((t, i) => <TeamBoard key={i} team={t} name={names[i]} logo={logos[i]} color={colors[i]} />)}</div>
        </Band>
      ) : (
        <EmptyBand>{done ? 'The last game data is no longer available. The rounds are under History.' : 'No game data for this match yet. The scoreboard appears once CS2 sends it.'}</EmptyBand>
      )}
      <div className={cn('grid gap-x-14 gap-y-6', map && map.phase !== 'warmup' && 'xl:grid-cols-[2fr_1fr]')}>
        {game && map && map.phase !== 'warmup' && <Rounds game={game} rules={rulesOf(match)} names={names} colors={colors}
          startedAs={maps.find((m) => m.map_name === map.name && m.veto_type !== 'ban')?.team1_started_as === 'T' ? 'T' : 'CT'} />}
        <Maps match={match} maps={maps} game={game} />
      </div>
      <Band><Connections match={match} health={health} data={health && status} /></Band>
    </>
  );
}
