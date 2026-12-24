import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { MapInfo, Match, MatchMap, Team, Tournament } from '@/types/catalog';
import { Field, FormPage, FormSection } from '@/components/admin/form';
import { MapResults } from '@/components/admin/MapResults';
import { Connections, DeleteMatch } from '@/components/admin/match-tools';
import { dataStatus, useHealth } from '@/director/useHealth';
import { ConfirmDialog, EmptyRow, Segmented } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useLive } from '@/contexts/LiveContext';
import { useToast } from '@/contexts/ToastContext';
import { useDeleted } from '@/hooks/useDeleted';
import { useDraft } from '@/hooks/useEntity';
import { parseServerDate, toInputValue } from '@/lib/dates';
import { bestOf, listPath, matchName } from '@/lib/match';
import { clashText, mergeVeto, pick, saveOver, twice, type Loaded } from '@/lib/merge';
import { isOutage, retry } from '@/lib/retry';
import { leaving } from '@/lib/unsaved';
import { apiError, liveQuestion, mapsApi, matchesApi, matchMapsApi, teamsApi, tournamentsApi } from '@/services/api';

interface VetoRow { veto_number: number; veto_type: string; veto_team: string; map_id: string; team1_started_as: string }
const blank = (count: number): VetoRow[] => Array.from({ length: count }, (_, i) => ({ veto_number: i + 1, veto_type: '', veto_team: '', map_id: '', team1_started_as: '' }));
const text = (v: unknown) => v === null || v === undefined ? '' : String(v);
const fresh = () => ({ team1_id: '', team2_id: '', tournament_id: '', decides_event: false, format: 'BO3', status: 'upcoming', match_date: toInputValue(new Date()), vetoes: [] as VetoRow[] });
type Form = ReturnType<typeof fresh>;
/** A match and its maps as the server sends them. */
type Saved = { match: Match; maps: MatchMap[] };
/** The form for a saved match. Old matches have maps without a veto order. They start with an empty veto of `steps`. */
function formOf({ match, maps }: Saved, steps: number): Form {
  return {
    team1_id: text(match.team1_id), team2_id: text(match.team2_id), tournament_id: text(match.tournament_id), decides_event: !!match.decides_event,
    format: match.format || 'BO3', status: match.status || 'upcoming',
    match_date: toInputValue(match.match_date ? parseServerDate(match.match_date) : new Date()),
    vetoes: maps.some((m) => m.veto_number !== null)
      ? maps.map(stepOf)
      : blank(steps),
  };
}
const fetchSaved = async (id: string): Promise<Saved> => {
  const [match, maps] = await Promise.all([matchesApi.getOne(id), matchMapsApi.getAll(id)]);
  return { match: match.data, maps: maps.data };
};
const poolSize = () => mapsApi.getPoolCount().then(({ data }) => Math.max(0, data.count));
/** Nothing leads back from a later status, except the recovery in the Director. */
const statuses = [['upcoming', 'Upcoming'], ['live', 'Live'], ['completed', 'Completed']];
const order = (status: string) => statuses.findIndex(([key]) => key === status);
const stepOf = (m: MatchMap): VetoRow => ({ veto_number: m.veto_number!, veto_type: text(m.veto_type), veto_team: text(m.veto_team), map_id: text(m.map_id), team1_started_as: text(m.team1_started_as) });
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
type Lists = { teams: Team[]; tournaments: Tournament[]; maps: MapInfo[] };

export default function MatchForm() {
  const navigate = useNavigate();
  const { id } = useParams();
  const health = useHealth(id)?.health;
  const { showToast } = useToast();
  const { matches, refresh } = useLive();
  const { value: form, saved, change, reset, rebase, dirty } = useDraft(fresh);
  const [lists, setLists] = useState<Lists>({ teams: [], tournaments: [], maps: [] });
  const loaded = useRef<Loaded<Form, Saved>>(undefined);
  // Map results that are typed but not saved. Each has its own button.
  const [pending, setPending] = useState(false);
  // Set once a new match exists but its veto could not be saved, so the next try updates that match.
  const [createdId, setCreatedId] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string>();
  const ready = loadedFor === (id ?? 'new');
  const gone = useDeleted(id);
  /** What CS2 has begun: no change of teams and format any more, and none of the steps in `steps`, by number. */
  const [played, setPlayed] = useState<{ begun: boolean; steps: Record<number, string> }>({ begun: false, steps: {} });
  const [ending, setEnding] = useState(false);
  const [question, ask] = useState<string>();
  const latest = useRef({ form, saved });
  useEffect(() => { latest.current = { form, saved }; });

  useEffect(() => retry(() => Promise.all([teamsApi.getAll(), tournamentsApi.getAll(), mapsApi.getAll()]),
    ([teams, tournaments, maps]) => setLists({ teams: teams.data, tournaments: tournaments.data, maps: maps.data }),
    (error) => showToast(apiError(error, 'Could not load teams, events and maps.'), 'error')), [showToast]);

  useEffect(() => {
    // A veto that could not be loaded must not look empty, or saving would erase it. So everything loads together.
    return retry(() => Promise.all([id ? fetchSaved(id) : undefined, poolSize()]), ([row, steps]) => {
      setLoadedFor(id ?? 'new');
      setCreatedId(undefined);
      const next = row ? formOf(row, steps) : { ...fresh(), vetoes: blank(steps) };
      loaded.current = row && { form: next, raw: row };
      reset(next);
    }, (error) => {
      showToast(apiError(error, 'Could not load the match.'), 'error');
      if (!isOutage(error)) navigate('/admin/matches');
    });
  }, [id, navigate, reset, showToast]);

  const setVeto = (index: number, patch: Partial<VetoRow>) => change({
    vetoes: form.vetoes.map((v, i) => i === index ? { ...v, ...patch, ...(patch.veto_type === 'ban' && { team1_started_as: '' }) } : v),
  });

  /** The game and the results change the match while this form is open. What they settle is taken over, the rest stays as typed. */
  const follow = useCallback((status: string, maps: MatchMap[]) => {
    const { form, saved } = latest.current, rows = maps.filter((m) => m.status !== 'upcoming' && m.veto_number !== null);
    const begun = status !== 'upcoming' || maps.some((m) => m.status !== 'upcoming');
    setPlayed({ begun, steps: Object.fromEntries(rows.map((m) => [m.veto_number, m.status])) });
    const take = (base: Form, own: boolean): Form => ({
      ...base, ...(begun && { team1_id: saved.team1_id, team2_id: saved.team2_id, format: saved.format }),
      // A later status chosen by hand stays chosen.
      status: own && base.status !== saved.status && order(base.status) > order(status) ? base.status : status,
      vetoes: base.vetoes.map((v) => {
        const row = rows.find((m) => m.veto_number === v.veto_number), old = saved.vetoes.find((o) => o.veto_number === v.veto_number);
        if (!row) return v;
        // A wrong starting side shows only once the map is live, so it can still be changed then.
        const side = own && row.status === 'live' && v.team1_started_as !== old?.team1_started_as;
        return { ...stepOf(row), ...(side && { team1_started_as: v.team1_started_as }) };
      }),
    });
    const next = take(form, true), now = take(saved, false);
    if (equal(next, form) && equal(now, saved)) return;
    const typed = (['team1_id', 'team2_id', 'format'] as const).some((key) => next[key] !== form[key])
      || form.vetoes.some((v, i) => !equal(v, next.vetoes[i]) && !equal(v, saved.vetoes[i]));
    if (typed) showToast('The match has begun, so your change of its teams, format or played maps was undone.', 'error');
    if (loaded.current) {
      const { raw } = loaded.current;
      loaded.current = { form: now, raw: { match: { ...raw.match, status: status as Match['status'] }, maps: raw.maps.map((m) => rows.find((r) => r.veto_number === m.veto_number) ?? m) } };
    }
    rebase(next, now);
    if (status !== saved.status) refresh();
  }, [rebase, refresh, showToast]);

  /** Saves the match and then its veto. `raw` is what the server had when the form was filled. */
  async function send(value: Form, target: string | undefined, raw: Saved | undefined, created: (id: string) => void, live = false): Promise<Saved> {
    const data = {
      team1_id: value.team1_id, team2_id: value.team2_id, tournament_id: value.tournament_id || null, decides_event: value.decides_event,
      format: value.format, match_date: new Date(value.match_date).toISOString(),
    };
    const { data: match } = await (target ? matchesApi.update(target, {
      ...data, live,
      // The game can change the status while this form is open, so only send a manual change.
      ...(raw && value.status !== raw.match.status && { status: value.status }),
      was: raw && pick(raw.match, Object.keys(data)),
    }) : matchesApi.create(data));
    if (!target) created(match.id);
    const { data: maps } = await matchMapsApi.updateVeto(match.id, value.vetoes.map((v) => ({
      veto_number: v.veto_number, veto_type: v.veto_type || null, veto_team: v.veto_team ? Number(v.veto_team) : null,
      map_id: v.map_id ? Number(v.map_id) : null, team1_started_as: v.team1_started_as || null,
    })), raw?.maps.filter((m) => m.veto_number !== null));
    return { match, maps };
  }
  const double = twice(form.vetoes).map((key) => lists.maps.find((m) => String(m.id) === key)?.display_name ?? 'A map');
  /** `agreed` says that the match may end, `live` that another event may change it on air. */
  async function save(agreed = false, live = false) {
    if (double.length) return showToast(double.join(' and ') + (double.length > 1 ? ' are' : ' is') + ' in the veto twice. Choose another map.', 'error');
    if (id && !agreed && form.status === 'completed' && saved.status !== 'completed') return setEnding(true);
    setSaving(true);
    let target = id ?? createdId;
    try {
      let row: Saved;
      if (id && loaded.current) {
        const steps = form.vetoes.length;
        const result = await saveOver(form, loaded.current, (value, raw) => send(value, id, raw, () => {}, live),
          async () => { const raw = await fetchSaved(id); return { form: formOf(raw, steps), raw }; }, mergeVeto);
        if ('clash' in result) {
          loaded.current = result.from;
          rebase(result.clash, result.from.form);
          return showToast(clashText('match'), 'error');
        }
        row = result.done;
      } else row = await send(form, target, undefined, (key) => setCreatedId(target = key));
      const next = formOf(row, form.vetoes.length);
      loaded.current = { form: next, raw: row };
      reset(next);
      refresh();
      showToast((id ? 'Match saved' : 'Match created') + (pending ? '. The map results still need their own Save.' : ''), 'success');
      // Stay here, so a live veto can be saved step by step.
      if (!id) navigate(`/admin/matches/${row.match.id}/edit`, { replace: true, ...leaving });
    } catch (error) {
      if (target) refresh();
      const live = liveQuestion(error);
      if (live) return ask(live);
      showToast(target ? apiError(error, id ? 'Could not save the match.' : 'The match exists, but its veto is not saved. Save again.') : apiError(error, 'Could not save the match.'), 'error');
    }
    finally { setSaving(false); }
  }

  const team = (key: string, fallback: string) => lists.teams.find((t) => String(t.id) === key)?.name || fallback;
  const name1 = team(form.team1_id, 'Team 1'), name2 = team(form.team2_id, 'Team 2');
  const teamOptions = <><option value="">Choose a team</option>{lists.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</>;
  const match = matches.find((m) => m.id === id);
  const pool = lists.maps.filter((m) => m.in_active_pool);
  const small = 'h-8';
  const locked = saved.status === 'upcoming' ? 'Locked with the format, because the match has map results. Remove those first.' : 'Locked with the format since the match has begun.';

  return (
    <FormPage title={id ? 'Edit ' + (match ? matchName(match) : 'match') : 'New match'} back={listPath(match)} dirty={dirty || pending} saving={saving} loading={!ready}
      gone={gone && <>This match was deleted. Nothing here can be saved any more. <Link className="underline" to="/admin/matches">Go to matches</Link></>}
      save={id || createdId ? 'Save match' : 'Create match'} onSave={() => save()}>
      <FormSection title="Teams" hint={played.begun ? locked : 'Team 1 appears on the left of the HUD.'}>
        <Field id="team1_id" label="Team 1"><NativeSelect required disabled={played.begun} value={form.team1_id} onChange={(e) => change({ team1_id: e.target.value })}>{teamOptions}</NativeSelect></Field>
        <Field id="team2_id" label="Team 2"><NativeSelect required disabled={played.begun} value={form.team2_id} onChange={(e) => change({ team2_id: e.target.value })}>{teamOptions}</NativeSelect></Field>
      </FormSection>
      <FormSection title="Schedule" hint="Your local time. The match goes live on its own once CS2 sends data.">
        <Field id="match_date" label="Start"><Input type="datetime-local" required max="9999-12-31T23:59" value={form.match_date} onChange={(e) => change({ match_date: e.target.value })} /></Field>
        <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-1.5">
          <span className="text-[13px] leading-[17px] font-semibold">Format</span>
          <Segmented label="Format" disabled={played.begun} value={form.format} onChange={(format) => change({ format })} options={['BO1', 'BO3', 'BO5'].map((v) => ({ value: v, name: bestOf(v) }))} />
        </div>
      </FormSection>
      <FormSection title="Event" hint="Sets the rules and the HUD.">
        <Field id="tournament_id" label="Event">
          <NativeSelect value={form.tournament_id} onChange={(e) => change({ tournament_id: e.target.value })}>
            <option value="">Standalone, MR12</option>
            {lists.tournaments.map((t) => <option key={t.id} value={t.id}>{[t.name, t.ruleset_name].filter(Boolean).join(', ')}</option>)}
          </NativeSelect>
        </Field>
        <label className="flex w-full items-center gap-2">
          <input type="checkbox" className="size-4" checked={form.decides_event} onChange={(e) => change({ decides_event: e.target.checked })} />
          Decides the event: show the winner scene after this match
        </label>
      </FormSection>
      <FormSection title="Map veto" hint={'Picks and the decider are played in this order.' + (Object.keys(played.steps).length ? ' Played maps are locked.' : '')}>
        <div className="w-full min-w-0">
          <Table className="min-w-[560px] table-fixed [&_td]:h-[43px] [&_td]:py-1 [&_td]:pl-0 [&_th]:h-7 [&_th]:pl-0">
            <TableHeader><TableRow><TableHead className="w-[9%]">Step</TableHead><TableHead className="w-[19%]">Type</TableHead><TableHead className="w-[27%]">Team</TableHead><TableHead className="w-[27%]">Map</TableHead><TableHead className="w-[18%] truncate" title={name1 + ' starts'}>{name1} starts</TableHead></TableRow></TableHeader>
            <TableBody>
              {!form.vetoes.length && <EmptyRow columns={5}>{ready ? 'No map is active. Activate maps under Tournaments, Maps.' : 'Loading the veto'}</EmptyRow>}
              {form.vetoes.map((v, i) => (
                <TableRow key={v.veto_number}>
                  <TableCell className="h-[43px] text-muted-foreground">{v.veto_number}</TableCell>
                  <TableCell><NativeSelect className={small} aria-label={`Step ${v.veto_number} type`} disabled={!!played.steps[v.veto_number]} value={v.veto_type} onChange={(e) => setVeto(i, { veto_type: e.target.value })}>
                    <option value="">Open</option><option value="ban">Ban</option><option value="pick">Pick</option><option value="decider">Decider</option></NativeSelect></TableCell>
                  {!v.veto_type && !v.map_id ? <TableCell colSpan={3} className="text-muted-foreground">Choose a type first</TableCell> : <>
                  <TableCell><NativeSelect className={small} aria-label={`Step ${v.veto_number} team`} disabled={!!played.steps[v.veto_number]} value={v.veto_team} onChange={(e) => setVeto(i, { veto_team: e.target.value })}>
                    <option value="">None</option><option value="1">{name1}</option><option value="2">{name2}</option></NativeSelect></TableCell>
                  <TableCell><NativeSelect className={small} aria-label={`Step ${v.veto_number} map`} disabled={!!played.steps[v.veto_number]} value={v.map_id} onChange={(e) => setVeto(i, { map_id: e.target.value })}>
                    <option value="">None</option>{lists.maps.filter((m) => pool.includes(m) || String(m.id) === v.map_id).map((m) => {
                      const other = form.vetoes.find((o) => o !== v && o.map_id === String(m.id));
                      return <option key={m.id} value={m.id} disabled={!!other && String(m.id) !== v.map_id}>{m.display_name}{other ? ', step ' + other.veto_number : ''}</option>;
                    })}</NativeSelect></TableCell>
                  <TableCell>{v.veto_type !== 'ban' && <NativeSelect className={small} aria-label={`Step ${v.veto_number} side`} disabled={played.steps[v.veto_number] === 'completed'} value={v.team1_started_as} onChange={(e) => setVeto(i, { team1_started_as: e.target.value })}>
                    <option value="">None</option><option value="CT">CT</option><option value="T">T</option></NativeSelect>}</TableCell>
                  </>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!!double.length && <p role="status" className="border-t pt-2 text-warning">In the veto twice: {double.join(', ')}. Choose another map for one of the steps.</p>}
        </div>
      </FormSection>
      {id && ready && <MapResults id={id} onPending={setPending} names={[name1, name2]} onState={follow} />}
      {id && (
        <FormSection title="Status" hint="Changes on its own. Only set it by hand if something went wrong.">
          <Field id="status" label="Match status" hint={saved.status === 'upcoming' ? undefined : 'To go back or to reset the whole series, use Score recovery in the Director setup.'}>
            <NativeSelect value={form.status} onChange={(e) => change({ status: e.target.value })}>
              {statuses.slice(statuses.findIndex(([key]) => key === saved.status)).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </NativeSelect>
          </Field>
          <div className="flex-[1_1_200px]" />
        </FormSection>
      )}
      {match && (
        <FormSection title="Connections" hint="Works at once, without saving.">
          <Connections match={match} health={health} data={health && dataStatus(health, null)} />
          <div className="flex w-full flex-wrap gap-2 border-t pt-4">
            <Button asChild variant="outline"><Link to={'/director/console/' + match.id}>Open Director</Link></Button>
            {match.status === 'live' && <Button asChild variant="outline"><Link to={`/admin/matches/${match.id}/live`}>Live view</Link></Button>}
            {match.status !== 'upcoming' && <Button asChild variant="outline"><Link to={`/admin/matches/${match.id}/history`}>History</Link></Button>}
          </div>
        </FormSection>
      )}
      {match && <FormSection title="Delete" hint="Removes the veto, scores and round history too."><DeleteMatch match={match} onDeleted={() => navigate(listPath(match), leaving)} /></FormSection>}
      <ConfirmDialog open={ending} onOpenChange={setEnding} title="End this match now?" action="End match" onConfirm={() => save(true)}>
        {saved.status === 'live' ? 'The match is live. ' : ''}It counts as completed and further game data is ignored. The only way back is Score recovery in the Director setup.
      </ConfirmDialog>
      <ConfirmDialog open={!!question} onOpenChange={(on) => { if (!on) ask(undefined); }} title="Change a live match?" action="Save anyway" onConfirm={() => save(true, true)}>{question}</ConfirmDialog>
    </FormPage>
  );
}
