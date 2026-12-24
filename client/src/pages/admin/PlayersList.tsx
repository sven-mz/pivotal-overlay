import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExternalLink, User } from 'lucide-react';
import type { Player, Team } from '@/types/catalog';
import CsvTools from '@/components/admin/csv-tools';
import { NothingFound, Pager, SearchBar, SortHead } from '@/components/admin/data-table';
import ServerImage from '@/components/ServerImage';
import { EmptyRow, PageHeader, RowActions, TeamLogo } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useRows } from '@/hooks/useEntity';
import { useSearch, useTable } from '@/hooks/useTable';
import { playerRows } from '@/lib/csv';
import { playersApi, teamsApi } from '@/services/api';

export default function PlayersList() {
  const { rows, remove, reload } = useRows<Player>(playersApi, 'player');
  const teams = useRows<Team>(teamsApi, 'team').rows ?? [];
  const search = useSearch(rows, (p) => [p.nickname, p.first_name, p.last_name, p.team_name, p.steam_id, p.country]);
  const [params] = useSearchParams();
  const [team, setTeam] = useState(params.get('team') ?? '');
  const [missing, setMissing] = useState(false);

  const clear = () => { search.setQuery(''); setTeam(''); setMissing(false); };
  const filtered = !!(search.active || team || missing);
  const found = search.found.filter((p) => (!team || String(p.team_id) === team) && (!missing || !p.camera_url));
  const table = useTable(found, {
    nickname: (p) => p.nickname, team: (p) => p.team_name, country: (p) => p.country,
    steam: (p) => p.steam_id ? 'Linked' : 'Missing', camera: (p) => p.camera_url ? 'Set up' : 'None',
  }, { initial: { by: 'nickname', up: true }, filter: [search.query, team, missing].join('\n') });
  const logos = new Map(teams.map((t) => [t.id, t.logo_url]));

  return (
    <>
      <PageHeader title="Players">
        <CsvTools kind="player" columns={['Nickname', 'First name', 'Last name', 'Steam ID', 'Country', 'Team', 'Coach']} read={async (table) => playerRows(table, (await teamsApi.getAll()).data)}
          save={(list, bulk) => playersApi.saveMany(list, true, bulk)} onSaved={reload}
          rows={(rows ?? []).map((p) => [p.nickname, p.first_name, p.last_name, p.steam_id, p.country, p.team_name, p.is_coach ? 'yes' : ''])}>
          Only the nickname is required. Players are found by Steam ID, or by nickname and team. Without a team the nickname must be unique. Empty cells change nothing.</CsvTools>
        <Button asChild><Link to="/admin/players/new">New player</Link></Button></PageHeader>
      <Table band className="min-w-[740px] table-fixed" toolbar={<SearchBar always search={search} kind="player" shown={found.length} onClear={clear} label="Search players" placeholder="Search name, country or Steam ID">
        <NativeSelect className="w-44" aria-label="Team" value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">All teams</option>{team && !teams.some((t) => String(t.id) === team) && <option value={team}>Deleted team</option>}{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </NativeSelect>
        <label className="flex h-10 items-center gap-2"><input type="checkbox" className="size-4" checked={missing} onChange={(e) => setMissing(e.target.checked)} />Without camera</label>
      </SearchBar>}>
        <TableHeader><TableRow><SortHead table={table} by="nickname" className="w-[24%]">Player</SortHead><SortHead table={table} by="team" className="w-[16%]">Team</SortHead>
          <SortHead table={table} by="country" className="w-[11%]">Country</SortHead><SortHead table={table} by="steam" className="w-[13%]">Steam ID</SortHead><SortHead table={table} by="camera" className="w-[12%]">Camera</SortHead><TableHead className="w-[24%] text-right">Actions</TableHead></TableRow></TableHeader>
        <TableBody>
          {!found.length && (rows && filtered
            ? <NothingFound columns={6} kind="player" onClear={clear} />
            : <EmptyRow columns={6}>{rows ? 'No players yet. Create the first one.' : 'Loading players'}</EmptyRow>)}
          {table.rows.map((p) => (
            <TableRow key={p.id}>
              <TableCell><div className="flex items-center gap-2.5">
                {p.picture_url ? <ServerImage url={p.picture_url} loading="lazy" className="size-[30px] shrink-0 rounded-full bg-muted object-cover object-top" />
                  : <span className="grid size-[30px] shrink-0 place-items-center rounded-full bg-border text-muted-foreground"><User className="size-4" /></span>}
                <span className="font-semibold">{p.nickname}</span><span className="truncate text-muted-foreground">{p.first_name} {p.last_name}</span>{!!p.is_coach && <span className="text-muted-foreground">Coach</span>}</div></TableCell>
              <TableCell>{p.team_name ? <div className="flex items-center gap-2"><TeamLogo url={logos.get(p.team_id!)} /><span className="truncate">{p.team_name}</span></div> : <span className="text-muted-foreground">No team</span>}</TableCell>
              <TableCell>{p.country}</TableCell>
              <TableCell className={p.steam_id ? '' : 'text-warning'} title={p.steam_id ?? undefined}>{p.steam_id ? 'Linked' : 'Missing'}</TableCell>
              <TableCell className={p.camera_url ? '' : 'text-muted-foreground'}>{p.camera_url ? 'Set up' : 'None'}</TableCell>
              <TableCell><RowActions kind="player" name={p.nickname} edit={`/admin/players/${p.id}/edit`} onDelete={() => remove(p.id, { nickname: p.nickname, team_name: p.team_name, live: p.live })}
                warning={(p.live ? `This player is in the live match ${p.live}. The HUD loses their name, photo and camera. ` : '') + 'This cannot be undone.'}>
                {p.steam_id && <Button asChild variant="outline" size="sm"><Link to={`/admin/players/${p.id}/positions`} aria-label={'Positions of ' + p.nickname}>Positions</Link></Button>}
                {p.steam_id && /^765611\d{11}$/.test(p.steam_id) && <Button asChild variant="ghost" size="icon" className="size-8 text-muted-foreground"><a href={'https://steamcommunity.com/profiles/' + p.steam_id} target="_blank" rel="noreferrer" aria-label={'Open Steam profile of ' + p.nickname} title="Open Steam profile"><ExternalLink /></a></Button>}
              </RowActions></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pager table={table} />
    </>
  );
}
