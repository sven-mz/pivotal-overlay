import { desktopServer } from '@/config';
import { Link } from 'react-router-dom';
import type { MapInfo } from '@/types/catalog';
import MoreMaps from '@/components/admin/MoreMaps';
import { NothingFound, Pager, SearchBar, SortHead } from '@/components/admin/data-table';
import { EmptyRow, PageHeader, RowActions, TeamLogo } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useRows } from '@/hooks/useEntity';
import { useSearch, useTable } from '@/hooks/useTable';
import { mapsApi } from '@/services/api';

export default function MapsList() {
  const { rows, remove } = useRows<MapInfo>(mapsApi, 'map');
  const search = useSearch(rows, (m) => [m.display_name, m.name]);
  const table = useTable(search.found, { name: (m) => m.display_name, code: (m) => m.name, pool: (m) => m.in_active_pool ? 'Active' : 'Inactive' },
    { initial: { by: 'name', up: true }, filter: search.query });
  return (
    <>
      <PageHeader title="Maps" note={rows && rows.filter((m) => m.in_active_pool).length + ' in the active pool'}><Button asChild><Link to="/admin/maps/new">New map</Link></Button></PageHeader>
      <Table band className="min-w-[560px] table-fixed" toolbar={<SearchBar search={search} kind="map" label="Search maps" placeholder="Search name or code" />}>
        <TableHeader><TableRow><SortHead table={table} by="name" className="w-[36%]">Map</SortHead><SortHead table={table} by="code" className="w-[26%]">Code</SortHead><SortHead table={table} by="pool" className="w-[20%]">Active pool</SortHead><TableHead className="w-[18%] text-right">Actions</TableHead></TableRow></TableHeader>
        <TableBody>
          {search.active && !search.found.length && <NothingFound columns={4} kind="map" onClear={() => search.setQuery('')} />}
          {!search.active && !rows?.length && <EmptyRow columns={4}>{rows ? 'No maps. The standard CS2 maps are added when the server starts with a new database.' : 'Loading maps'}</EmptyRow>}
          {table.rows.map((m) => (
            <TableRow key={m.id}>
              <TableCell><div className="flex items-center gap-2 font-semibold"><TeamLogo url={m.icon_url} />{m.display_name}</div></TableCell>
              <TableCell className="text-muted-foreground">{m.name}</TableCell>
              <TableCell className={m.in_active_pool ? '' : 'text-muted-foreground'}>{m.in_active_pool ? 'Active' : 'Inactive'}</TableCell>
              <TableCell><RowActions kind="map" name={m.display_name} edit={`/admin/maps/${m.id}/edit`} onDelete={() => remove(m.id, { name: m.name, display_name: m.display_name })}
                used={m.matches ? `${m.matches === 1 ? 'A match uses' : m.matches + ' matches use'} this map. Edit the map and take it out of the active pool instead.` : undefined} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pager table={table} />
      {/* Drawing radars changes the source, which an installed app does not have. */}
      {!desktopServer && <div className="-my-5"><MoreMaps /></div>}
    </>
  );
}
