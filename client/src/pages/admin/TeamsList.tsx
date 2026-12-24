import { Link } from 'react-router-dom';
import type { Team } from '@/types/catalog';
import CsvTools from '@/components/admin/csv-tools';
import { NothingFound, Pager, SearchBar, SortHead } from '@/components/admin/data-table';
import { EmptyRow, PageHeader, RowActions, TeamLogo } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useRows } from '@/hooks/useEntity';
import { useSearch, useTable } from '@/hooks/useTable';
import { teamRows } from '@/lib/csv';
import { teamsApi } from '@/services/api';

export default function TeamsList() {
  const { rows, remove, reload } = useRows<Team>(teamsApi, 'team');
  const search = useSearch(rows, (t) => [t.name, t.short_name]);
  const table = useTable(search.found, { name: (t) => t.name, short: (t) => t.short_name },
    { initial: { by: 'name', up: true }, filter: search.query });
  return (
    <>
      <PageHeader title="Teams">
        <CsvTools kind="team" columns={['Name', 'Short name']} read={teamRows} save={teamsApi.saveMany} onSaved={reload}
          rows={(rows ?? []).map((t) => [t.name, t.short_name])}>
          Name and short name are required. A team with the same name is updated and keeps its logo.</CsvTools>
        <Button asChild><Link to="/admin/teams/new">New team</Link></Button></PageHeader>
      <Table band className="min-w-[560px] table-fixed" toolbar={<SearchBar search={search} kind="team" label="Search teams" placeholder="Search name or short name" />}>
        <TableHeader><TableRow><SortHead table={table} by="name" className="w-[55%]">Team</SortHead><SortHead table={table} by="short" className="w-[27%]">Short name</SortHead><TableHead className="w-[18%] text-right">Actions</TableHead></TableRow></TableHeader>
        <TableBody>
          {search.active && !search.found.length && <NothingFound columns={3} kind="team" onClear={() => search.setQuery('')} />}
          {!search.active && !rows?.length && <EmptyRow columns={3}>{rows ? 'No teams yet. Create two teams to set up a match.' : 'Loading teams'}</EmptyRow>}
          {table.rows.map((t) => (
            <TableRow key={t.id}>
              <TableCell><div className="flex items-center gap-2.5 font-semibold"><TeamLogo url={t.logo_url} size={26} />{t.name}</div></TableCell>
              <TableCell>{t.short_name}</TableCell>
              <TableCell><RowActions kind="team" name={t.name} edit={`/admin/teams/${t.id}/edit`} onDelete={() => remove(t.id, { name: t.name, short_name: t.short_name })}
                used={t.matches ? `This team plays in ${t.matches === 1 ? 'a match. Delete that match' : t.matches + ' matches. Delete those matches'} first.` : undefined}
                warning="Its players are kept, but without a team. This cannot be undone." /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pager table={table} />
    </>
  );
}
