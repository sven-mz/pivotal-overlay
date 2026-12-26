import axios from 'axios';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Band, ConfirmDialog, EmptyBand, PageHeader } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { desktopServer, GSI_URL } from '@/config';
import CardLimits from '@/director/CardLimits';
import { defaults, type Scene } from '@/director/program';
import RuleForm from '@/director/RuleForm';
import { useLive } from '@/contexts/LiveContext';
import { useToast } from '@/contexts/ToastContext';
import { useMatchActions } from '@/hooks/useMatchActions';
import { isAddress, isLocal, onHost, serverPC } from '@/lib/address';
import { formatMatchDate, upcomingOf } from '@/lib/dates';
import { matchName, saveConfigFile } from '@/lib/match';
import { HudConfigs } from '@/components/admin/match-tools';
import { useUnsaved } from '@/lib/unsaved';
import { cn } from '@/lib/utils';
import { InstallConfig } from '@/components/admin/install-config';
import { apiError, stationsApi, type Station } from '@/services/api';
import type { Match } from '@/types/catalog';

const ADDRESS = 'stations.address';
function statusOf(s: Station, offline: boolean, match?: Match) {
  // What was heard last says nothing about now.
  if (offline) return { text: 'The server does not answer.', ok: false };
  if (s.match_id && !match) return { text: 'Loading the match', ok: true };
  if (!match) return { text: 'No match', ok: true };
  if (match.status === 'completed') return { text: 'Finished. Choose the next match.', ok: true };
  if (s.age === null || s.age > 6000) return { text: 'No game data', ok: false };
  if (s.waiting) return { text: 'Waiting for a new map. CS2 still sends the previous game.', ok: false };
  if (s.warning) return { text: s.warning, ok: false };
  return { text: 'Receiving game data', ok: true };
}

/** The name saves on its own when the field is left. One that was not saved stays here and says so. */
function StationName({ name, onSave }: { name: string; onSave: (name: string, was: string) => Promise<boolean> }) {
  /** What is typed, and the name it is meant to replace. */
  const [draft, type] = useState<{ from: string; to: string }>();
  const [state, set] = useState<'typing' | 'saving' | 'open'>('typing');
  const to = draft?.to.trim() ?? '';
  useUnsaved(!!draft && state !== 'saving');
  const drop = () => { type(undefined); set('typing'); };
  async function save(was: string) {
    if (!to || to === name) return drop();
    set('saving');
    if (await onSave(to, was)) drop(); else set('open');
  }
  const renamed = !!draft && state !== 'saving' && draft.from !== name && to !== name;
  return (
    <div className="grid gap-1.5">
      <Input aria-label="Station name" maxLength={40} value={draft?.to ?? name} className="font-semibold"
        onChange={(e) => { type({ from: draft?.from ?? name, to: e.target.value }); set('typing'); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        onBlur={() => { if (draft && state === 'typing') { if (renamed && to) set('open'); else save(draft.from); } }} />
      {(renamed || state === 'open') && <div role="status" className="grid gap-1.5 text-[13px]">
        <p className="text-warning">{renamed ? `Somebody else renamed this station to "${name}".` : 'This name is not saved.'}</p>
        <div className="flex flex-wrap gap-1.5"><Button variant="outline" size="sm" onClick={() => save(name)}>Save my name</Button>
          <Button variant="outline" size="sm" onClick={drop}>Keep the saved name</Button></div></div>}
    </div>
  );
}

/** The app on the PC of the station: a code to pair it, then how that PC is. */
function StationApp({ station, host, onChanged }: { station: Station; host: string; onChanged: () => void }) {
  const { showToast } = useToast();
  const [code, setCode] = useState<string>();
  const [removing, setRemoving] = useState(false);
  const app = station.app;
  /** The code is used up once the app answers. */
  const paired = !!app?.online;
  if (paired && code) setCode(undefined);
  async function pair() {
    try { setCode((await stationsApi.pair(station.id)).data.code); } catch (error) { showToast(apiError(error, 'Could not get a code.'), 'error'); }
  }
  async function unpair() {
    try { await stationsApi.unpair(station.id); } catch (error) { showToast(apiError(error, 'Could not disconnect the app.'), 'error'); }
    onChanged();
  }
  const state = !app ? '' : !app.online ? 'The app on the station PC is not connected.'
    : app.problem || (app.restart ? 'CS2 has a new config. Restart CS2 on the station PC.' : `App connected. CS2 ${app.cs2 ? 'runs' : 'is closed'}, OBS ${app.obs ? 'runs' : 'is closed'}.`);
  const address = host || (isLocal(location.hostname) ? '' : location.hostname);
  return (
    <div className="grid gap-1.5 border-t pt-2.5">
      {app && <p role="status" className={cn('text-muted-foreground', (!app.online || app.problem || app.restart) && 'text-warning')}>{state}</p>}
      {code && <div role="status" className="grid gap-1">
        <p>Open the app on the station PC, choose Station, then {serverPC}, and enter the code. If it is not listed there, enter the address too.</p>
        <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1">
          <dt className="text-muted-foreground">Code</dt><dd className="font-display text-xl font-bold tracking-widest">{code}</dd>
          <dt className="text-muted-foreground">Address</dt><dd className="font-semibold">{address ? address + ':' + new URL(GSI_URL).port : <span className="font-normal text-warning">Enter the network address of the server PC above first.</span>}</dd>
        </dl>
        <p className="text-[13px] text-muted-foreground">It works once, for ten minutes.{desktopServer && ' Let other PCs connect must be on in the Settings of this app.'}</p></div>}
      <div className="flex flex-wrap gap-1.5">
        {!paired && <Button variant="outline" size="sm" onClick={pair}>{code ? 'New code' : app ? 'Pair again' : 'Pair station PC'}</Button>}
        {app && <Button variant="outline" size="sm" onClick={() => setRemoving(true)}>Disconnect app</Button>}
      </div>
      <ConfirmDialog open={removing} onOpenChange={setRemoving} title={'Disconnect the app of ' + station.name + '?'} action="Disconnect app" onConfirm={unpair}>
        CS2 there keeps its config and goes on sending game data. Number keys can no longer be set, and the app has to be paired again.
      </ConfirmDialog>
    </div>
  );
}

type CardProps = { station: Station; stations: Station[]; host: string; offline: boolean; onChanged: () => void; /** The station is about to go, by hand. */ onDelete: (id: number) => void };
function StationCard({ station, stations, host, offline, onChanged, onDelete }: CardProps) {
  const { matches, live, refresh } = useLive();
  const { showToast } = useToast();
  const { copy } = useMatchActions();
  /** The match to come, and the running one it was chosen for. */
  const [next, setNext] = useState<{ to: string | null; from: string | null }>();
  const [deleting, setDeleting] = useState(false);
  const match = matches.find((m) => m.id === station.match_id);
  const onAir = match?.status === 'live';
  // A match that somebody else just created is not in the list yet.
  const unknown = !!station.match_id && !match;
  useEffect(() => { if (unknown) refresh(); }, [unknown, refresh]);
  const status = statusOf(station, offline, match);
  const ruled = Object.keys(station.rules ?? {}) as Scene[];
  const taken = new Set(stations.filter((s) => s.id !== station.id).map((s) => s.match_id));
  const open = [...live, ...upcomingOf(matches)].filter((m) => !taken.has(m.id) && m.id !== match?.id);

  /** Resolves to whether it worked. */
  async function run(work: () => Promise<unknown>, failed: string, done?: string) {
    let ok = true;
    try { await work(); if (done) showToast(done, 'success'); } catch (error) { ok = false; showToast(apiError(error, failed), 'error'); }
    onChanged();
    return ok;
  }
  const save = (change: object, done?: string) => run(() => stationsApi.update(station.id, change), 'Could not change the station.', done);
  /** The server refuses when the station has another match by now, or when a match went live that is not shown as live here. */
  const change = (to: string | null, from: string | null, known: boolean) => run(async () => {
    try { await stationsApi.update(station.id, { match_id: to, was: { match_id: from }, live: known }); } catch (error) {
      if (!axios.isAxiosError(error) || !error.response?.data?.live) throw error;
      refresh(); setNext({ to, from });
    }
  }, 'Could not change the station.');
  // The question was about another match, so it goes.
  const moved = !!next && next.from !== station.match_id;
  useEffect(() => { if (moved) showToast('Somebody else just changed the match on ' + station.name + '. Choose again if you still want yours.', 'error'); }, [moved, showToast, station.name]);
  return (
    <section aria-label={station.name} className="grid content-start gap-3">
      <StationName name={station.name} onSave={(name, was) => save({ name, was: { name: was } })} />
      <label className="grid gap-1 text-[13px] font-semibold">Match
        <NativeSelect value={station.match_id ?? ''} onChange={(e) => {
          const id = e.target.value || null;
          // Taking a running match off the air needs a second look.
          if (onAir) setNext({ to: id, from: station.match_id }); else change(id, station.match_id, false);
        }}>
          <option value="">No match</option>
          {unknown && <option value={station.match_id!}>Loading the match</option>}
          {match && <option value={match.id}>{matchName(match)}</option>}
          {open.map((m) => <option key={m.id} value={m.id}>{matchName(m)}{m.status === 'live' ? ', live' : m.match_date ? ', ' + formatMatchDate(m.match_date) : ''}</option>)}
        </NativeSelect></label>
      <p role="status" className={cn('text-muted-foreground', !status.ok && 'text-warning')}>{status.text}</p>
      {station.waiting && match && <Button variant="outline" size="sm" onClick={() => save({ waiting: false, was: { match_id: station.match_id } })}>Use the running game</Button>}
      <div className="flex flex-wrap gap-1.5 border-t pt-2.5">
        <Button variant="outline" size="sm" onClick={() => copy(onHost(host || location.hostname, location.origin) + '/overlay/station/' + station.id, 'OBS link copied')}>Copy OBS link</Button>
        <Button variant="outline" size="sm" onClick={() => copy(onHost(host || location.hostname, location.origin) + '/director/dock/station/' + station.id, 'Dock link copied')}>Copy dock link</Button>
        <Button variant="outline" size="sm" onClick={() => run(async () => saveConfigFile((await stationsApi.config(station.id, host ? onHost(host, GSI_URL) : GSI_URL)).data), 'Could not download the CS2 config.', 'CS2 config downloaded')}>Download CS2 config</Button>
        <InstallConfig size="sm" label={'Install on ' + serverPC} install={(live) => stationsApi.install(station.id, live)} />
        <HudConfigs size="sm" />
      </div>
      <StationApp station={station} host={host} onChanged={onChanged} />
      <details className="border-t pt-2.5">
        <summary className="font-semibold">Automation rules <span className="font-normal text-muted-foreground">{ruled.length ? ruled.length + ' own' : 'standard'}</span></summary>
        <div className="grid gap-2 pt-2">
          <RuleForm rules={station.rules ?? {}} own={ruled} remove="Back to standard" onSave={(scene, rule) => save({ rules: { [scene]: rule } }, 'remove' in rule ? 'Standard rule restored' : 'Rule saved')}
            note={(scene) => (ruled.includes(scene) ? 'For every match on this station.' : 'Standard rule.') + ' A match with its own rule for this scene in the Director keeps it.'} />
        </div>
      </details>
      <details className="border-t pt-2.5">
        <summary className="font-semibold">Player card in the buy time <span className="font-normal text-muted-foreground">{station.card ? 'own limits' : 'standard'}</span></summary>
        <div className="grid gap-2 pt-2">
          <CardLimits card={station.card ?? defaults.card} own={!!station.card} remove="Back to standard" onSave={(card) => save({ card }, 'remove' in card ? 'Standard limits restored' : 'Limits saved')} />
          <p className="text-[13px] leading-[17px] text-muted-foreground">For every match on this station, from the next buy time. A match with its own limits in the Director keeps them.</p>
        </div>
      </details>
      <div className="flex justify-between gap-1.5">
        {match ? <Button asChild size="sm"><Link to={'/director/console/' + match.id}>Director</Link></Button> : <span />}
        <Button variant="destructive" size="sm" onClick={() => setDeleting(true)}>Delete</Button>
      </div>
      <ConfirmDialog open={!!next && !moved} onOpenChange={() => setNext(undefined)} title="Change a running match?" action="Change match" onConfirm={() => next && change(next.to, next.from, true)}>
        {match ? matchName(match) : 'The match'} is live on {station.name}. Its HUD leaves this OBS link at once.
      </ConfirmDialog>
      <ConfirmDialog open={deleting} onOpenChange={setDeleting} title={'Delete ' + station.name + '?'} action="Delete station" onConfirm={() => run(async () => { onDelete(station.id); await stationsApi.delete(station.id, station.match_id, onAir); }, 'Could not delete the station.')}>
        {onAir && <strong className="text-warning">{matchName(match)} is live on it. Its HUD leaves this OBS link at once. </strong>}
        Its OBS link and CS2 config stop working. The match itself is kept.
      </ConfirmDialog>
    </section>
  );
}

export default function Stations() {
  const { showToast } = useToast();
  const [stations, setStations] = useState<Station[]>();
  const [offline, setOffline] = useState(false);
  const [creating, setCreating] = useState(false);
  /** The address as typed. Links use the last one that was valid. */
  const [address, setAddress] = useState(() => localStorage.getItem(ADDRESS) ?? (isLocal(location.hostname) ? '' : location.hostname));
  const [host, setHost] = useState(() => (isAddress(address) ? address : ''));
  const [wrong, setWrong] = useState(!!address && !host);
  /** Stations deleted in this window, and the ones seen last. */
  const deleted = useRef(new Set<number>()), known = useRef<Station[]>([]), asked = useRef(0), shown = useRef(0);
  const load = useCallback(async () => {
    const turn = ++asked.current;
    try {
      const { data } = await stationsApi.getAll();
      // An answer from before the last change must not bring the old state back.
      if (turn < shown.current) return;
      shown.current = turn;
      const gone = known.current.filter((s) => !deleted.current.has(s.id) && !data.some((d) => d.id === s.id));
      known.current = data;
      if (gone.length) showToast('Somebody else deleted ' + gone.map((s) => s.name).join(', ') + '.', 'error');
      setStations(data); setOffline(false);
    } catch { if (turn >= shown.current) setOffline(true); }
  }, [showToast]);
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 2000);
    return () => window.clearInterval(timer);
  }, [load]);
  async function add() {
    setCreating(true);
    try { await stationsApi.create(); } catch (error) { showToast(apiError(error, 'Could not create the station.'), 'error'); }
    await load();
    setCreating(false);
  }
  return (
    <>
      <PageHeader title="Stations" note="One per production PC"><Button disabled={!stations || creating} onClick={add}>New station</Button></PageHeader>
      <p className="max-w-[75ch] text-muted-foreground">The OBS link and the CS2 config of a station are set up once. After that you only choose which match is on it. Stations run side by side.</p>
      <label className="grid max-w-[420px] gap-1 text-[13px] font-semibold">Network address of the server PC
        <Input value={address} aria-invalid={wrong} placeholder="Only this PC" onChange={(e) => { setAddress(e.target.value); setWrong(false); }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          onBlur={() => {
            const value = address.trim();
            if (value && !isAddress(value)) { setWrong(true); return; }
            localStorage.setItem(ADDRESS, value); setAddress(value); setHost(value);
          }} />
        {wrong && <span role="status" className="font-normal text-warning">Enter only a name or a full IP address, such as 192.168.1.20. Links and configs still use {host || location.hostname}.</span>}
        <span className="font-normal text-muted-foreground">Goes into the OBS links and downloaded configs. Needed when OBS or CS2 runs on another PC.</span></label>
      {!stations?.length
        ? <EmptyBand>{stations ? 'No stations yet. Create one for every PC that shows a match.' : offline ? 'The server does not answer. This page keeps trying.' : 'Loading stations'}</EmptyBand>
        : <Band className="grid gap-x-10 gap-y-12 sm:grid-cols-2 2xl:grid-cols-3">{stations.map((s) => <StationCard key={s.id} station={s} stations={stations} host={host} offline={offline} onChanged={load} onDelete={(id) => deleted.current.add(id)} />)}</Band>}
    </>
  );
}
