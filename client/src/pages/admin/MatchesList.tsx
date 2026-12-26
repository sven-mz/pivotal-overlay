import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Match } from '@/types/catalog';
import { NothingFound, Pager, SearchBar, SortHead } from '@/components/admin/data-table';
import { Band, EmptyRow, PageHeader, RowActions, TeamLogo } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useLive } from '@/contexts/LiveContext';
import { useOutput } from '@/director/useOutput';
import { AddToObs } from '@/components/admin/app-buttons';
import { deleteWarning, useMatchActions } from '@/hooks/useMatchActions';
import { useSearch, useTable } from '@/hooks/useTable';
import { formatMatchDate, parseServerDate, upcomingOf } from '@/lib/dates';
import { bestOf, mapRound, matchName, scoreOf } from '@/lib/match';

const searchText = (m: Match) => [m.team1_name, m.team2_name, m.team1_short_name, m.team2_short_name, m.tournament_name];
const SEARCH = { label: 'Search matches', placeholder: 'Search team or event', always: true };

function Teams({ match }: { match: Match }) {
  return (
    <div className="flex items-center gap-2 font-semibold">
      <TeamLogo url={match.team1_logo_url} />{match.team1_name}
      <span className="font-normal text-muted-foreground">vs</span>
      <TeamLogo url={match.team2_logo_url} />{match.team2_name}
    </div>
  );
}

/** The columns Match and Event. */
function MatchCells({ match }: { match: Match }) {
  return (
    <>
      <TableCell><Teams match={match} /></TableCell>
      <TableCell className="truncate" title={match.tournament_name || undefined}>{match.tournament_name}</TableCell>
    </>
  );
}

function Actions({ match, children }: { match: Match; children?: ReactNode }) {
  const { copyOverlay, remove } = useMatchActions();
  const name = matchName(match);
  return (
    <TableCell>
      <RowActions kind="match" name={name} edit={`/admin/matches/${match.id}/edit`} onDelete={() => remove(match)} warning={deleteWarning(match)}>
        {children}
        {match.status === 'completed'
          ? <>
            <Button asChild variant="outline" size="sm"><Link to={'/director/console/' + match.id} aria-label={'Direct ' + name}>Director</Link></Button>
            <Button asChild variant="outline" size="sm"><Link to={`/admin/matches/${match.id}/history`} aria-label={'History of ' + name}>History</Link></Button>
          </>
          : <Button variant="outline" size="sm" aria-label={'Copy OBS link of ' + name} onClick={() => copyOverlay(match.id)}>Copy OBS link</Button>}
      </RowActions>
    </TableCell>
  );
}

function LiveRow({ match }: { match: Match }) {
  const { game, output, alert } = useOutput(match);
  const score = scoreOf(game);
  return (
    <TableRow>
      <MatchCells match={match} />
      <TableCell className="font-display text-lg font-extrabold">{score ? `${score.first} : ${score.second}` : ''}</TableCell>
      <TableCell>{game?.map ? mapRound(game.map) : bestOf(match.format)}</TableCell>
      <TableCell className={alert ? 'text-warning' : ''}>{output}</TableCell>
      <Actions match={match}>
        <Button asChild size="sm" variant="outline"><Link to={`/admin/matches/${match.id}/live`} aria-label={'Live view of ' + matchName(match)}>Live view</Link></Button>
        <Button asChild size="sm" variant="outline"><Link to={'/director/console/' + match.id} aria-label={'Direct ' + matchName(match)}>Director</Link></Button>
      </Actions>
    </TableRow>
  );
}

/** Upcoming or completed matches. Without "initial" they stay in the order of the server. */
function Matches({ kind, title, search, empty, initial }: {
  kind: string; title?: string; search: ReturnType<typeof useSearch<Match>>; empty: string; initial?: { by: 'start'; up: boolean }
}) {
  const table = useTable(search.found, {
    match: matchName, event: (m) => m.tournament_name, format: (m) => m.format,
    start: (m) => m.match_date ? parseServerDate(m.match_date).getTime() : null,
  }, { initial, filter: search.query });
  return (
    <>
      {title && <h2 className="-mb-2.5 text-lg font-semibold">{title}</h2>}
      <Table band className="min-w-[860px] table-fixed" toolbar={<SearchBar search={search} kind="match" {...SEARCH} />}>
        <TableHeader><TableRow><SortHead table={table} by="match" className="w-[33%]">Match</SortHead><SortHead table={table} by="event" className="w-[17%]">Event</SortHead><SortHead table={table} by="format" className="w-[9%]">Format</SortHead><SortHead table={table} by="start" className="w-[15%]">Start</SortHead><TableHead className="w-[26%] text-right">Actions</TableHead></TableRow></TableHeader>
        <TableBody>
          {!search.found.length && (search.active ? <NothingFound columns={5} kind={kind + ' match'} onClear={() => search.setQuery('')} /> : <EmptyRow columns={5}>{empty}</EmptyRow>)}
          {table.rows.map((m) => (
            <TableRow key={m.id}>
              <MatchCells match={m} />
              <TableCell>{m.format}</TableCell>
              <TableCell>{m.match_date ? formatMatchDate(m.match_date) : 'Not set'}</TableCell>
              <Actions match={m} />
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pager table={table} />
    </>
  );
}

const ServerDown = () => <p role="status" className="text-warning">The server is not answering. This page updates on its own once it is back.</p>;

/** Every completed match, the latest first. "?q=" starts with a search. */
export function CompletedMatches() {
  const { matches, loaded, server } = useLive();
  const [params] = useSearchParams();
  const search = useSearch(matches.filter((m) => m.status === 'completed'), searchText, params.get('q') ?? '');
  return (
    <>
      <PageHeader title="Completed matches" />
      {!server && <ServerDown />}
      <Matches kind="completed" search={search}
        empty={loaded ? 'No completed match yet. A match moves here once a team has won it.' : 'Loading matches'} />
    </>
  );
}

/** Live and upcoming matches. */
export default function MatchesList() {
  const { matches, live, loaded, server } = useLive();
  const { copyOverlay } = useMatchActions();
  // Live matches stay in view whatever is searched for.
  const search = useSearch(upcomingOf(matches), searchText);

  return (
    <>
      <PageHeader title="Matches"><Button asChild><Link to="/admin/matches/new">New match</Link></Button></PageHeader>
      {!server && <ServerDown />}
        {!!live.length && (
          <>
            <h2 className="-mb-2.5 text-lg font-semibold">Live</h2>
            <Table band className="min-w-[1120px] table-fixed">
              <TableHeader><TableRow><TableHead className="w-[25%]">Match</TableHead><TableHead className="w-[12%]">Event</TableHead><TableHead className="w-[7%]">Score</TableHead><TableHead className="w-[12%]">Map</TableHead><TableHead className="w-[10%]">Showing</TableHead><TableHead className="w-[34%] text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>{live.map((m) => <LiveRow key={m.id} match={m} />)}</TableBody>
            </Table>
          </>
        )}
        <Matches kind="upcoming" title="Upcoming" search={search} initial={{ by: 'start', up: true }}
          empty={loaded ? 'No upcoming match. Create one to get its OBS link and CS2 config.' : 'Loading matches'} />
        {search.active && !search.found.length && (
          <p className="text-center text-muted-foreground">Already played? <Link className="underline" to={'/admin/completed?q=' + encodeURIComponent(search.query.trim())}>Search completed matches</Link></p>
        )}
        <Band className="flex flex-wrap content-start items-center justify-between gap-x-4 gap-y-3 !py-4">
          <div>
            <h2 className="font-semibold">One OBS link for all matches</h2>
            <p className="text-[13px] leading-[17px] text-muted-foreground">Shows the current match and moves on to the next one. Only if you never run two matches at once.</p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm"><Link to="/overlay/live" target="_blank">Open overlay</Link></Button>
            <AddToObs id="live" size="sm" />
            <Button variant="outline" size="sm" onClick={() => copyOverlay('live')}>Copy OBS link</Button>
          </div>
        </Band>
    </>
  );
}
