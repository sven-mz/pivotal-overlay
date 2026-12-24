import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { CS2GameState } from '@/types/gamestate';
import type { Match, Player, Team } from '@/types/catalog';
import { MatchHeader } from '@/components/admin/match-header';
import { Band, ConfirmDialog, EmptyBand } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/contexts/ToastContext';
import { useDeleted } from '@/hooks/useDeleted';
import { dataStatus, useHealth } from '@/director/useHealth';
import { isOutage, retry } from '@/lib/retry';
import { apiError, gsiApi, matchesApi, playersApi, teamsApi } from '@/services/api';

const isSteam = (id: string) => /^765611\d{11}$/.test(id);

export default function MatchPlayers() {
  const { id } = useParams<{ id: string }>();
  const { showToast } = useToast();
  const [game, setGame] = useState<CS2GameState | null>(null);
  const [profiles, setProfiles] = useState<Player[]>([]);
  const [match, setMatch] = useState<Match>();
  const [missing, lose] = useState(false);
  const gone = useDeleted(id) || missing;
  const [turn, count] = useState(0);
  /** The team whose players come from another one, until the operator agrees. */
  const [asking, ask] = useState<{ players: object[]; name: string; moving: string[] }>();
  const health = useHealth(id)?.health;
  const [teams, setTeams] = useState<Team[]>([]);
  const [chosen, choose] = useState<Partial<Record<1 | 2, string>>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => Promise.all([gsiApi.getState(id!), playersApi.getAll(), matchesApi.getOne(id!)]).then(([{ data }, players, now]) => {
    setMatch(now.data);
    count((n) => n + 1);
    setGame(data && Object.keys(data).length ? data : null);
    setProfiles(players.data);
  }).catch((error) => console.error('Failed to fetch live data:', error)), [id]);
  useEffect(() => {
    if (!id) return;
    const stop = retry(() => Promise.all([matchesApi.getOne(id), teamsApi.getAll()]), ([m, t]) => { setMatch(m.data); setTeams(t.data); }, (e) => lose(!isOutage(e)));
    load();
    const timer = setInterval(load, 5000);
    return () => { stop(); clearInterval(timer); };
  }, [id, load]);

  async function save(players: object[], done: string) {
    setBusy(true);
    try { await playersApi.saveMany(players); await load(); showToast(done, 'success'); }
    catch (error) { showToast(apiError(error, 'Could not save the players.'), 'error'); }
    finally { setBusy(false); }
  }

  const add = (players: object[], to: string) => save(players, `${players.length === 1 ? '1 player is' : players.length + ' players are'} now in ${to}`);

  // The profile decides who is a coach. The game data only follows with its next update.
  const everyone = Object.entries({ ...game?.allplayers, ...game?.coaches }).map(([steam, p]) => {
    const profile = profiles.find((x) => x.steam_id === steam);
    return { steam, name: p.name, team: p.team, profile, coach: !!profile?.is_coach };
  });
  if (!match || gone) return <p className="text-muted-foreground">{gone ? <>This match no longer exists. <Link className="underline" to="/admin/matches">Go to matches</Link></> : 'Loading match'}</p>;
  return (
    <>
      <MatchHeader match={match} game={game} fresh={dataStatus(health, game).ok} revision={turn} />
      {!everyone.length ? (
        <EmptyBand>No game data for this match. Players appear here once CS2 sends it.</EmptyBand>
      ) : (
        <Band className="grid items-start gap-x-14 gap-y-7 xl:grid-cols-2">
          {(['CT', 'T'] as const).map((side) => {
            const title = side === 'CT' ? 'Counter-terrorists' : 'Terrorists';
            const list = everyone.filter((p) => p.team === side).sort((a, b) => Number(a.coach) - Number(b.coach));
            // The choice belongs to the team, not to the side, because the sides change at half time.
            const first = side === (game?.team1Side ?? 'CT'), slot = first ? 1 : 2;
            const team = chosen[slot] ?? String(first ? match.team1_id : match.team2_id), name = teams.find((t) => String(t.id) === team)?.name;
            const ready = list.filter((p) => !p.coach && isSteam(p.steam));
            const moving = ready.filter((p) => p.profile?.team_id && String(p.profile.team_id) !== team).map((p) => `${p.profile!.nickname} (${p.profile!.team_name})`);
            return (
              <section key={side} className="flex min-w-0 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="mr-auto font-semibold">{title}</h2>
                  <NativeSelect className="w-40" aria-label={'Team for ' + title} value={team} onChange={(e) => choose({ ...chosen, [slot]: e.target.value })}>
                    {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </NativeSelect>
                  <Button disabled={busy || !name || !ready.length}
                    onClick={() => {
                      const players = ready.map((p) => ({ steam_id: p.steam, nickname: p.name, team_id: Number(team) }));
                      if (moving.length) ask({ players, name: name!, moving }); else add(players, name!);
                    }}>
                    Add {ready.length} to team
                  </Button>
                </div>
                <Table className="min-w-[480px]">
                  <TableHeader><TableRow><TableHead>In game</TableHead><TableHead>Profile</TableHead><TableHead className="w-56 text-right">Action</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {list.map(({ steam, name: nick, profile, coach }) => (
                      <TableRow key={steam}>
                        <TableCell className="font-semibold" title={steam}>{nick}</TableCell>
                        <TableCell className={profile ? '' : 'text-warning'}>{profile ? [profile.nickname, profile.team_name, coach && 'coach'].filter(Boolean).join(', ') : 'Not linked'}</TableCell>
                        <TableCell><div className="flex justify-end gap-1">
                          {(profile || isSteam(steam)) && <Button asChild size="sm" variant="outline">
                            {profile ? <Link to={`/admin/players/${profile.id}/edit`}>Edit</Link>
                              : <Link to={`/admin/players/new?steam_id=${steam}&nickname=${encodeURIComponent(nick)}`}>Add player</Link>}
                          </Button>}
                          {isSteam(steam) && <Button size="sm" variant="outline" disabled={busy}
                            onClick={() => save([{ steam_id: steam, nickname: nick, is_coach: !coach }], nick + (coach ? ' is a player again' : ' is now a coach and hidden from the HUD'))}>
                            {coach ? 'Make player' : 'Make coach'}</Button>}
                        </div></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </section>
            );
          })}
        </Band>
      )}
      <ConfirmDialog open={!!asking} onOpenChange={(on) => { if (!on) ask(undefined); }} title={`Move players to ${asking?.name}?`} action="Move players"
        onConfirm={() => asking && add(asking.players, asking.name)}>
        {asking?.moving.join(', ')} {asking?.moving.length === 1 ? 'leaves the present team' : 'leave their present teams'}. This counts for every match.
      </ConfirmDialog>
    </>
  );
}
