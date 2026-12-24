import { Link } from 'react-router-dom';
import { NothingFound, Pager, SearchBar, SortHead } from '@/components/admin/data-table';
import { EmptyRow, PageHeader, RowActions } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useLive } from '@/contexts/LiveContext';
import { useStreams } from '@/hooks/useStreams';
import { useSearch, useTable } from '@/hooks/useTable';
import { formatMatchDate, parseServerDate } from '@/lib/dates';
import { matchName } from '@/lib/match';
import { lengthOf, matchesOf, sortStreams } from '@/lib/streams';
import type { Stream } from '@/services/api';

const STATUS = { live: 'On air', planned: 'Planned', over: 'Over' };
/** When it went on air, or is planned to. */
const startOf = (s: Stream) => s.started_at ?? s.start_at;

export default function StreamsList() {
  const { streams, remove } = useStreams();
  const { matches, server } = useLive();
  const { live, planned, over } = sortStreams(streams ?? []);
  const names = (s: Stream) => matchesOf(s, matches).map(matchName);
  const search = useSearch([...live, ...planned, ...over], (s) => [s.name, ...names(s)]);
  const table = useTable(search.found, {
    name: (s) => s.name, status: (s) => STATUS[s.status], matches: (s) => s.matches.length,
    start: (s) => { const start = startOf(s); return start ? parseServerDate(start).getTime() : null; },
  }, { filter: search.query });
  return (
    <>
      <PageHeader title="Streams"><Button asChild><Link to="/admin/streams/new">New stream</Link></Button></PageHeader>
      {!server && <p role="status" className="text-warning">The server is not answering. This page updates on its own once it is back.</p>}
      <Table band className="min-w-[860px] table-fixed" toolbar={<SearchBar search={search} kind="stream" label="Search streams" placeholder="Search stream or team" always />}>
        <TableHeader><TableRow><SortHead table={table} by="name" className="w-[24%]">Stream</SortHead><SortHead table={table} by="status" className="w-[10%]">Status</SortHead><SortHead table={table} by="start" className="w-[17%]">Start</SortHead><TableHead className="w-[11%]">Length</TableHead><SortHead table={table} by="matches">Matches</SortHead><TableHead className="w-[14%] text-right">Actions</TableHead></TableRow></TableHeader>
        <TableBody>
          {!search.found.length && (search.active ? <NothingFound columns={6} kind="stream" onClear={() => search.setQuery('')} />
            : <EmptyRow columns={6}>{streams ? 'No stream yet. A stream is one broadcast with its matches in order.' : 'Loading streams'}</EmptyRow>)}
          {table.rows.map((s) => {
            const start = startOf(s), list = names(s).join(', ');
            return (
              <TableRow key={s.id}>
                <TableCell className="truncate font-semibold" title={s.name}>{s.name}</TableCell>
                <TableCell>{STATUS[s.status]}</TableCell>
                <TableCell>{start ? formatMatchDate(start) : 'Not set'}</TableCell>
                <TableCell>{lengthOf(s)}</TableCell>
                <TableCell className="truncate" title={list}>{list || 'None'}</TableCell>
                <TableCell><RowActions kind="stream" name={s.name} edit={`/admin/streams/${s.id}/edit`} onDelete={() => remove(s)} warning="Its matches and their results are kept. This cannot be undone." /></TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <Pager table={table} />
    </>
  );
}
