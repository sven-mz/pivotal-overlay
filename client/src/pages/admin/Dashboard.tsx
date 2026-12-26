import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, Plus } from 'lucide-react';
import type { Match, MatchMap, Player, Team } from '@/types/catalog';
import { InstallConfig } from '@/components/admin/install-config';
import { Band, PageHeader, TeamLogo } from '@/components/admin/page';
import { Score } from '@/components/admin/score';
import { StatusLight } from '@/components/admin/status';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useLive } from '@/contexts/LiveContext';
import { useClock } from '@/director/automation';
import { dataStatus, useHealth, type Health } from '@/director/useHealth';
import { useOutput } from '@/director/useOutput';
import { AddToObs } from '@/components/admin/app-buttons';
import { useMatchActions } from '@/hooks/useMatchActions';
import { useStreams } from '@/hooks/useStreams';
import { formatMatchDate, upcomingOf } from '@/lib/dates';
import { seriesOf } from '@/lib/board';
import { mapName, matchName } from '@/lib/match';
import { connections, dataTodos, todos, type OnAir, type Todo, type Veto } from '@/lib/readiness';
import { retry } from '@/lib/retry';
import { countdown, lengthOf, matchesOf, placeOf, sortStreams } from '@/lib/streams';
import { cn } from '@/lib/utils';
import api, { gsiApi, matchMapsApi, playersApi, teamsApi, type Stream } from '@/services/api';

/** Planned streams checked and listed, further to-dos folded into a number, and past streams listed. */
const SHOWN = 6, TODOS = 6, PAST = 5;

type Checks = { teams: Team[]; players: Player[]; vetoes: Record<string, Veto>; onAir: Record<string, OnAir> };
/** What is missing for a match. Undefined until it has been checked. */
type Open = (match: Match) => Todo[] | undefined;
const link = 'text-accent-foreground underline-offset-4 hover:underline';
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : one.endsWith('ch') ? 'es' : 's'}`;

/** What a live match shows and how its series stands. */
function useLiveMatch(match?: Match) {
  const out = useOutput(match);
  const health = useHealth(match?.id)?.health;
  const [maps, setMaps] = useState<MatchMap[]>([]);
  const map = out.game?.map, id = match?.id;
  useEffect(() => id ? retry(() => matchMapsApi.getAll(id), ({ data }) => setMaps(data)) : undefined, [id, out.revision, map?.name, map?.phase]);
  const { maps: done } = seriesOf(maps);
  // The last map stays in the game data until the next one starts.
  const ended = map?.phase === 'gameover' && maps.some((m) => m.map_name === map.name && m.status === 'completed');
  const number = done.length + (ended ? 0 : 1);
  // Without an open output nobody sees the HUD, whatever the Director has chosen.
  const closed = health?.outputs === 0;
  return { ...out, health, ended, number, bad: out.alert || closed,
    showing: !closed ? out.output : out.alert ? out.output + ', not open in OBS' : 'Not open in OBS' };
}

function Fact({ name, bad, children }: { name: string; bad?: boolean; children: ReactNode }) {
  return <div><dt className="text-[13px] leading-5 text-muted-foreground">{name}</dt><dd className={cn('flex min-h-6 items-center gap-2.5 font-semibold', bad && 'text-warning')}>{children}</dd></div>;
}

function LiveRow({ match }: { match: Match }) {
  const { game, health, showing, bad, ended, number } = useLiveMatch(match);
  const data = dataStatus(health, game), map = game?.map;
  const text = data.ok || !health || health.held || health.age === null ? data.text : `None for ${Math.round(health.age / 1000)} s`;
  return (
    <TableRow className="h-[69px]">
      <TableCell>
        <div className="grid grid-cols-[minmax(0,1fr)_84px_minmax(0,1fr)] items-center gap-2 font-semibold">
          <span className="flex min-w-0 items-center gap-2.5"><TeamLogo url={match.team1_logo_url} size={28} /><span className="truncate" title={match.team1_name}>{match.team1_name}</span></span>
          <Score match={match} game={game} className="text-center text-[28px] leading-8" />
          <span className="flex min-w-0 items-center gap-2.5"><span className="truncate" title={match.team2_name}>{match.team2_name}</span><TeamLogo url={match.team2_logo_url} size={28} /></span>
        </div>
      </TableCell>
      <TableCell>{map ? mapName(map.name) : 'Waiting'}
        <span className="block text-[13px] leading-[17px] text-muted-foreground first-letter:uppercase">{map && map.phase !== 'warmup' && map.phase !== 'gameover' && `Round ${map.round + 1}, `}map {number} of {match.format.replace(/\D/g, '')}{ended && ', ended'}</span></TableCell>
      <TableCell className={cn('whitespace-normal', bad && 'text-warning')}>{showing}</TableCell>
      <TableCell><StatusLight tone={data.ok ? 'ok' : 'bad'} className={data.ok ? '[&>span]:font-normal [&>span]:text-muted-foreground' : ''}>{text}</StatusLight>
        {health?.warning && <span className="block text-[13px] leading-[17px] whitespace-normal text-warning">{health.warning}</span>}</TableCell>
      <TableCell><div className="flex justify-end gap-2">
        <Button asChild variant="outline" size="sm"><Link to={'/admin/streams/new?match=' + match.id} aria-label={'New stream with ' + matchName(match)}>New stream</Link></Button>
        <Button asChild variant="outline" size="sm"><Link to={`/admin/matches/${match.id}/live`} aria-label={'Live view of ' + matchName(match)}>Live view</Link></Button>
        <Button asChild variant="outline" size="sm"><Link to={'/director/console/' + match.id} aria-label={'Direct ' + matchName(match)}>Open Director</Link></Button>
      </div></TableCell>
    </TableRow>
  );
}

function Todos({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <li className="flex min-h-[59px] items-center gap-3.5 border-t py-2">
      <span role="img" aria-label="Open" className="size-[18px] shrink-0 rounded-full border-2 border-warning" />
      <div className="min-w-0 flex-1"><div className="font-semibold">{title}</div><div className="text-[13px] leading-[17px] text-muted-foreground">{note}</div></div>
      {children}
    </li>
  );
}

/** The matches of a stream in order, and where it stands. */
function RunningOrder({ matches, open, className }: { matches: Match[]; open?: Open; className?: string }) {
  return (
    <section aria-label="Running order" className={cn('min-w-0', className)}>
      <h3 className="pb-3 font-semibold">Running order</h3>
      {!matches.length && <p className="border-t pt-3 text-muted-foreground">No match yet. Add them under Edit stream.</p>}
      <ol>
        {matches.map((m) => {
          const live = m.status === 'live', over = m.status === 'completed', name = matchName(m);
          const missing = !live && !over && open?.(m)?.length;
          const page = live ? ['live', 'Live view'] : over ? ['history', 'History'] : ['edit', 'Edit'];
          return (
            <li key={m.id} className="flex min-h-[47px] items-center gap-3 border-t py-1.5">
              <span className={cn('w-14 shrink-0 text-[13px]', live ? 'font-semibold' : 'text-muted-foreground')}>{live ? 'Now' : over ? 'Done' : 'To come'}</span>
              <span className={cn('flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5', over ? 'text-muted-foreground' : 'font-semibold')}>
                <TeamLogo url={m.team1_logo_url} /><span className="min-w-0 break-words">{m.team1_name}</span><span className="font-normal text-muted-foreground">vs</span><TeamLogo url={m.team2_logo_url} /><span className="min-w-0 break-words">{m.team2_name}</span></span>
              {!!missing && <span className="shrink-0 text-warning">{missing} to do</span>}
              <Button asChild variant="outline" size="sm"><Link to={`/admin/matches/${m.id}/${page[0]}`} aria-label={page[1] + ' of ' + name}>{page[1]}</Link></Button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** A stream that is on air gets the head of the page: whether it runs, and how far it is. */
function OnStream({ stream, matches, open, setStatus }: { stream: Stream; matches: Match[]; open: Open; setStatus: ReturnType<typeof useStreams>['setStatus'] }) {
  const { live, last, next, done } = placeOf(matches);
  // Between two matches the last one is still on screen.
  const shown = live ?? last ?? next;
  const { game, health, showing, bad, ended, number } = useLiveMatch(shown);
  useClock();
  const data = dataStatus(health, game), map = game?.map, obs = stream.obs;
  const target = live ?? next ?? last;
  return (
    <>
      <section aria-label={'On stream now: ' + stream.name} className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[28px] leading-9 font-bold max-sm:text-xl"><span className="min-w-0 break-words">{stream.name}</span>
              <span className="rounded-[5px] bg-live px-2.5 py-0.5 text-sm leading-5 font-bold text-live-foreground">On air</span></h2>
            <p className="mt-1.5 text-muted-foreground">For <strong className="font-semibold text-foreground">{lengthOf(stream)}</strong>, since {formatMatchDate(stream.started_at!).replace(/^[TY]/, (c) => c.toLowerCase())}</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button asChild variant="outline"><Link to={`/admin/streams/${stream.id}/edit`} aria-label={'Edit ' + stream.name}>Edit stream</Link></Button>
            <Button variant="outline" onClick={() => setStatus(stream, 'over')}>Mark as over</Button>
            {target && <Button asChild><Link to={'/director/console/' + target.id} aria-label={'Direct ' + matchName(target)}>Open Director</Link></Button>}
          </div>
        </div>
        <dl className="flex flex-wrap gap-x-14 gap-y-3">
          <Fact name="OBS" bad={obs?.stream === false}>{!obs ? <span className="font-normal text-muted-foreground">Unknown, not connected in the Director</span> : (obs.stream ? 'Streaming' : 'Not streaming') + (obs.record ? ', recording' : '')}</Fact>
          {shown && <Fact name="On screen" bad={live ? bad : health?.outputs === 0}>{showing}</Fact>}
          {live && <Fact name="Game data" bad={!data.ok || !!health?.warning}>{health?.warning ?? data.text}</Fact>}
          {live ? <Fact name="Match"><span>{live.team1_short_name} <Score match={live} game={game} className="text-lg leading-6" /> {live.team2_short_name}
            <span className="font-normal text-muted-foreground">{map && `, ${mapName(map.name)}`}, map {number} of {live.format.replace(/\D/g, '')}{ended && ', ended'}</span></span></Fact>
            : <Fact name="Match" bad={done}>{done ? 'All matches are over' : next ? (last ? 'Break before ' : 'Before ') + matchName(next) : 'None in this stream'}</Fact>}
          {live && open(live)?.filter((t) => t.key !== 'data' + live.id).map((t) => <Fact key={t.key} name={t.title} bad>{t.short}<Button asChild variant="outline" size="sm" className="h-6 px-2 text-sm text-foreground"><Link to={t.to} aria-label={t.action + ', ' + t.title}>Fix</Link></Button></Fact>)}
        </dl>
      </section>
      <Band><RunningOrder matches={matches} open={open} /></Band>
    </>
  );
}

/** The stream that comes next, with everything that is still missing. */
function NextStream({ stream, matches, open, failed, first, setStatus }: { stream: Stream; matches: Match[]; open: Open; failed: boolean; first: boolean; setStatus: ReturnType<typeof useStreams>['setStatus'] }) {
  const { copyOverlay } = useMatchActions();
  useClock();
  // OBS and CS2 are set up for the match that opens the stream. The others follow during the show.
  // While another stream is on air they still belong to that one: a new CS2 config would cut its game data.
  const opener = placeOf(matches).next, edit = `/admin/streams/${stream.id}/edit`;
  const health = useHealth(opener?.id)?.health;
  const { obs, data } = connections(health) ?? {};
  const checked = matches.every((m) => open(m)) && (!first || !opener || !!health);
  const { text, late } = countdown(stream);
  // Teams can play more than once, so each gap is listed once. What belongs to one match names it.
  const gaps = [...new Map(matches.filter((m) => m.status !== 'completed').flatMap((m) => (open(m) ?? []).map((t) => [t.key, { ...t, note: t.key.endsWith(m.id) && matches.length > 1 ? matchName(m) + ': ' + t.note.charAt(0).toLowerCase() + t.note.slice(1) : t.note }] as const))).values()];
  const rows = [
    ...(stream.start_at ? [] : [<Todos key="start" title="Start time" note="Not set yet"><Button asChild variant="outline" size="sm"><Link to={edit}>Set start</Link></Button></Todos>]),
    ...(matches.length ? [] : [<Todos key="matches" title="Matches" note="None in this stream yet"><Button asChild variant="outline" size="sm"><Link to={edit}>Add matches</Link></Button></Todos>]),
    ...(first && opener && obs && !obs.ok ? [<Todos key="obs" title="OBS overlay" note={obs.note}><AddToObs id={opener.id} size="sm" /><Button variant="outline" size="sm" onClick={() => copyOverlay(opener.id)}>Copy link</Button></Todos>] : []),
    ...(first && opener && data && !data.ok && !health?.held ? [<Todos key="cs2" title="CS2 data" note={data.note}>{health?.station ? <Button asChild variant="outline" size="sm"><Link to="/admin/stations">Open stations</Link></Button>
      : <InstallConfig size="sm" install={(live) => gsiApi.install(opener.id, live)} />}</Todos>] : []),
    ...gaps.map((t) => <Todos key={t.key} title={t.title} note={t.note}><Button asChild variant="outline" size="sm"><Link to={t.to} aria-label={t.action + ', ' + t.title}>{t.action}</Link></Button></Todos>),
  ];
  return (
    <Band className="flex flex-wrap items-stretch gap-8">
      <section aria-label={'Next stream: ' + stream.name} className="min-w-0 flex-[1_1_440px]">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pb-3.5">
          <div className="min-w-0">
            <p className="text-[13px] leading-5 text-muted-foreground">Next stream, {count(matches.length, 'match')}</p>
            <h2 className="mt-0.5 text-xl leading-7 font-semibold break-words">{stream.name}</h2>
            <p className="text-muted-foreground">{stream.start_at && formatMatchDate(stream.start_at)}</p>
          </div>
          <div className="sm:text-right"><p className={cn('font-semibold', late && 'text-warning')}>{text}</p>
            <p className={rows.length ? 'text-warning' : 'text-muted-foreground'}>{failed ? 'Could not check the stream. Trying again.' : !checked ? 'Checking' : rows.length ? count(rows.length, 'thing') + ' to do' : 'Ready'}</p></div>
        </div>
        <ul>
          {rows.slice(0, TODOS)}
          {rows.length > TODOS && <li className="border-t py-3 text-muted-foreground">And {rows.length - TODOS} more. The running order shows which matches they belong to.</li>}
          {checked && !rows.length && <li className="flex min-h-[59px] items-center gap-3 border-t text-muted-foreground"><Check aria-hidden className="size-[18px] text-primary" />{first ? 'Matches, teams, players, vetoes, OBS and game data are ready.' : 'Matches, teams, players and vetoes are ready.'}</li>}
        </ul>
        <div className="flex flex-wrap gap-2.5 border-t pt-4">
          {opener && <Button asChild variant={first ? 'default' : 'outline'}><Link to={'/director/console/' + opener.id} aria-label={'Direct ' + matchName(opener)}>Open Director</Link></Button>}
          <Button asChild variant="outline"><Link to={edit} aria-label={'Edit ' + stream.name}>Edit stream</Link></Button>
          {first && opener && <Button asChild variant="outline"><Link to={'/admin/check?match=' + opener.id}>Check setup</Link></Button>}
          <Button variant="outline" onClick={() => setStatus(stream, 'live')}>Mark as on air</Button>
        </div>
      </section>
      <RunningOrder matches={matches} open={open} className="flex-[1_1_380px] xl:border-l xl:pl-8" />
    </Band>
  );
}

const names = (matches: Match[]) => matches.map(matchName).join(', ') || 'None yet';

function Later({ streams, matches, open, failed }: { streams: Stream[]; matches: Match[]; open: Open; failed: boolean }) {
  return (
    <section aria-label="Later streams" className="min-w-0">
      <h2 className="font-semibold">Later</h2>
      {failed && <p role="status" className="pt-1 text-warning">Could not check these streams. Trying again.</p>}
      <Table className="min-w-[760px] table-fixed">
        <TableHeader><TableRow><TableHead className="w-[26%]">Stream</TableHead><TableHead className="w-[17%]">Start</TableHead><TableHead>Matches</TableHead><TableHead className="w-[12%]">To do</TableHead><TableHead className="w-[12%] text-right">Action</TableHead></TableRow></TableHeader>
        <TableBody>{streams.map((s) => {
          const list = matchesOf(s, matches), gaps = list.map(open);
          const missing = new Set(gaps.flatMap((g) => g?.map((t) => t.key) ?? [])).size;
          return (
            <TableRow key={s.id}>
              <TableCell className="truncate font-semibold" title={s.name}>{s.name}</TableCell>
              <TableCell className={s.start_at ? '' : 'text-warning'}>{s.start_at ? formatMatchDate(s.start_at) : 'Not set'}</TableCell>
              <TableCell className={cn('truncate', !list.length && 'text-warning')} title={names(list)}>{names(list)}</TableCell>
              <TableCell className={missing ? 'text-warning' : ''}>{gaps.some((g) => !g) ? !failed && 'Checking' : missing || (list.length ? 'Ready' : '')}</TableCell>
              <TableCell className="text-right"><Button asChild variant="outline" size="sm"><Link to={`/admin/streams/${s.id}/edit`} aria-label={'Prepare ' + s.name}>Prepare</Link></Button></TableCell>
            </TableRow>
          );
        })}</TableBody>
      </Table>
    </section>
  );
}

function LastStreams({ streams, matches }: { streams: Stream[]; matches: Match[] }) {
  return (
    <section aria-label="Last streams" className="min-w-0">
      <div className="flex items-baseline justify-between gap-3"><h2 className="font-semibold">Last streams</h2><Link to="/admin/streams" className={link}>All streams</Link></div>
      <Table className="min-w-[760px] table-fixed">
        <TableHeader><TableRow><TableHead className="w-[26%]">Stream</TableHead><TableHead className="w-[17%]">Start</TableHead><TableHead className="w-[11%]">Length</TableHead><TableHead>Matches</TableHead><TableHead className="w-[12%]">Recorded</TableHead><TableHead className="w-[10%] text-right">Action</TableHead></TableRow></TableHeader>
        <TableBody>{streams.map((s) => {
          const list = matchesOf(s, matches), start = s.started_at ?? s.start_at;
          return (
            <TableRow key={s.id}>
              <TableCell className="truncate font-semibold" title={s.name}>{s.name}</TableCell>
              <TableCell>{start ? formatMatchDate(start) : 'Not set'}</TableCell>
              <TableCell>{lengthOf(s) ?? 'Unknown'}</TableCell>
              <TableCell className="truncate" title={names(list)}>{names(list)}</TableCell>
              <TableCell>{s.recorded ? `${s.recorded} of ${list.length}` : 'No'}</TableCell>
              <TableCell className="text-right"><Button asChild variant="outline" size="sm"><Link to={`/admin/streams/${s.id}/edit`} aria-label={'Open ' + s.name}>Open</Link></Button></TableCell>
            </TableRow>
          );
        })}</TableBody>
      </Table>
    </section>
  );
}

/** Start page: the stream on air, the next one with what it still needs, and the last ones.
    A live match that is in no stream is listed too, so nothing on air is ever hidden. */
export default function Dashboard() {
  const { matches, live, loaded, server } = useLive();
  const { streams, setStatus } = useStreams();
  const [checks, setChecks] = useState<Checks>();
  const [failed, setFailed] = useState(false);
  const { live: onAir, planned, over } = sortStreams(streams ?? []);
  const next = planned[0], later = planned.slice(1, SHOWN);
  const placed = new Set(streams?.flatMap((s) => s.matches));
  const loose = streams ? live.filter((m) => !placed.has(m.id)) : [];
  const waiting = streams ? upcomingOf(matches).filter((m) => !placed.has(m.id)) : [];

  // Both lists are loaded again every few seconds. Everything is checked anew with them, so this page never lags behind.
  useEffect(() => {
    if (!loaded || !streams) return;
    const sorted = sortStreams(streams);
    const checked = [...sorted.live, ...sorted.planned.slice(0, SHOWN)].flatMap((s) => matchesOf(s, matches)).filter((m) => m.status !== 'completed');
    return retry(async (): Promise<Checks> => {
      const [teams, players, maps, health] = await Promise.all([
        teamsApi.getAll(), playersApi.getAll(),
        Promise.all(checked.map(async (m) => (await matchMapsApi.getAll(m.id)).data as MatchMap[])),
        Promise.all(checked.map(async (m) => (await api.get<Health>('/diagnostics/' + m.id)).data)),
      ]);
      return {
        teams: teams.data, players: players.data,
        vetoes: Object.fromEntries(checked.map((m, i) => [m.id, { set: maps[i].filter((row) => row.map_id).length, all: maps[i].length }])),
        onAir: Object.fromEntries(checked.map((m, i) => [m.id, { ...health[i], playing: maps[i].some((row) => row.status === 'live') }])),
      };
    }, (result) => { setChecks(result); setFailed(false); }, () => setFailed(true));
  }, [matches, streams, loaded]);

  // Whether the overlay is open in OBS has a place of its own, and the start is that of the stream.
  const open: Open = (m) => m.status === 'completed' ? [] : checks?.vetoes[m.id]
    && [...dataTodos(m, checks.onAir[m.id]), ...todos([m], checks.teams, checks.players, checks.vetoes)].filter((t) => t.key !== 'obs' + m.id && t.key !== 'date' + m.id);

  return (
    <>
      <PageHeader title="Dashboard">
        <Button asChild variant="outline"><Link to="/admin/matches/new"><Plus />New match</Link></Button>
        <Button asChild variant={onAir.length || next ? 'outline' : 'default'}><Link to="/admin/streams/new"><Plus />New stream</Link></Button>
      </PageHeader>
      {!server && <p role="status" className="text-warning">The server is not answering. This page updates on its own once it is back.</p>}

      {onAir.map((s) => <OnStream key={s.id} stream={s} matches={matchesOf(s, matches)} open={open} setStatus={setStatus} />)}

      {!!loose.length && (
        <Table band className="min-w-[960px] table-fixed">
          <TableHeader><TableRow><TableHead className="w-[34%]">Live without a stream</TableHead><TableHead className="w-[13%]">Map</TableHead><TableHead className="w-[13%]">On screen</TableHead><TableHead className="w-[12%]">Game data</TableHead><TableHead className="text-right">Open</TableHead></TableRow></TableHeader>
          <TableBody>{loose.map((m) => <LiveRow key={m.id} match={m} />)}</TableBody>
        </Table>
      )}

      {next ? <NextStream key={next.id} stream={next} matches={matchesOf(next, matches)} open={open} failed={failed} first={!onAir.length} setStatus={setStatus} />
        : <Band><h2 className="font-semibold">Next stream</h2>
            <p className="mt-1 text-muted-foreground">{streams ? 'Nothing is planned. A stream is one broadcast with its matches in order.' : 'Loading streams'}</p></Band>}

      {!!waiting.length && <p className="text-muted-foreground">{count(waiting.length, 'upcoming match')} {waiting.length === 1 ? 'is' : 'are'} in no stream yet. <Link to="/admin/matches" className={link}>Show matches</Link></p>}
      {!!later.length && <Later streams={later} matches={matches} open={open} failed={failed} />}
      {!!over.length && <LastStreams streams={over.slice(0, PAST)} matches={matches} />}
    </>
  );
}
