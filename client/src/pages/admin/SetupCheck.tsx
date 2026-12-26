import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AddToObs, StartCs2 } from '@/components/admin/app-buttons';
import { InstallConfig } from '@/components/admin/install-config';
import { Band, PageHeader, SectionHeader } from '@/components/admin/page';
import { StatusLight } from '@/components/admin/status';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { consolePort, desktopApp, inApp, openAppSettings, type PcCheck } from '@/config';
import { useLive } from '@/contexts/LiveContext';
import { useHealths } from '@/director/useHealth';
import { useMatchActions } from '@/hooks/useMatchActions';
import { formatMatchDate, upcomingOf } from '@/lib/dates';
import { matchName } from '@/lib/match';
import { setupChecks, stationChecks, type Check } from '@/lib/readiness';
import { gsiApi, setupApi, stationsApi, type Setup, type Station } from '@/services/api';

const isPaired = (s: Station): s is Station & { app: NonNullable<Station['app']> } => !!s.app;

function Checks({ title, note, list, fix }: { title: string; note?: string; list: Check[]; fix: (check: Check) => ReactNode }) {
  return (
    <section aria-label={title}>
      <SectionHeader title={title} note={note} />
      <ul className="mt-3">
        {list.map((c) => (
          <li key={c.key} className="flex min-h-[59px] flex-wrap items-center gap-x-6 gap-y-2 border-t py-2">
            <StatusLight tone={c.ok ? 'ok' : c.ok === false ? 'bad' : 'idle'} className="w-32 [&>span]:text-foreground">{c.title}
              <span className="sr-only">{c.ok ? ', ready' : c.ok === false ? ', to do' : ''}</span></StatusLight>
            <p className={'min-w-0 flex-[1_1_320px] ' + (c.ok === false ? 'text-warning' : 'text-muted-foreground')}>{c.note}</p>
            <div className="flex flex-wrap gap-2">{fix(c)}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Everything a show needs, checked at once: this PC for one match, and every paired station. */
export default function SetupCheck() {
  const { matches, live, loaded, server } = useLive();
  const { copyOverlay } = useMatchActions();
  const [params, setParams] = useSearchParams();
  const [setup, setSetup] = useState<Setup>();
  const [stations, setStations] = useState<Station[]>([]);
  const [pc, setPc] = useState<PcCheck>();
  const [busy, setBusy] = useState(false);
  const open = [...live, ...upcomingOf(matches)];
  const match = open.find((m) => m.id === params.get('match')) ?? open[0];
  const station = stations.find((s) => match && s.match_id === match.id), paired = stations.filter(isPaired);
  const health = useHealths([...new Set([match?.id, ...paired.map((s) => s.match_id)].filter((id) => !!id))] as string[]);

  const look = useCallback(() => Promise.all([setupApi.get(), stationsApi.getAll()]).then(([a, b]) => { setSetup(a.data); setStations(b.data); }, () => { /* The line at the top says that the server is gone. */ }), []);
  // OBS can show a message for every program that connects, so the app only looks when somebody wants to know.
  const check = useCallback(async () => {
    setBusy(true);
    const [found] = await Promise.all([desktopApp?.checkPc?.(consolePort()).catch(() => undefined), look()]);
    setPc(found);
    setBusy(false);
  }, [look]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first look
    check();
    const timer = window.setInterval(look, 3000);
    // Back from CS2 or OBS, where something was just changed.
    window.addEventListener('focus', check);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', check); };
  }, [check, look]);

  const list = setup && setupChecks({ setup, match, health: match && health[match.id], pc, station, console: consolePort() });
  const groups = paired.map((s) => ({ station: s, list: stationChecks(s, matches.find((m) => m.id === s.match_id), s.match_id ? health[s.match_id] : undefined) }));
  const missing = [...list ?? [], ...groups.flatMap((g) => g.list)].filter((c) => c.ok === false).length;
  const install = async (known: boolean) => { await (station ? stationsApi.install(station.id, known) : gsiApi.install(match!.id, known)); look(); };
  const fix = ({ fix: what }: Check) => what === 'install' ? match && <InstallConfig size="sm" install={install} />
    : what === 'start' ? <StartCs2 size="sm" onDone={check} />
    : what === 'add' ? match && <><AddToObs id={match.id} size="sm" onDone={check} /><Button variant="outline" size="sm" onClick={() => copyOverlay(match.id)}>Copy OBS link</Button></>
    : what === 'director' ? match && <Button asChild variant="outline" size="sm"><Link to={'/director/console/' + match.id}>Open Director</Link></Button>
    : what === 'stations' ? <Button asChild variant="outline" size="sm"><Link to="/admin/stations">Open stations</Link></Button>
    : what === 'settings' ? inApp && <Button variant="outline" size="sm" onClick={openAppSettings}>Open Settings</Button> : null;
  return (
    <>
      <PageHeader title="Setup check" note={!list ? 'Checking' : missing ? `${missing} to do` : match ? 'Everything is ready' : undefined}>
        {open.length > 0 && <NativeSelect aria-label="Match" className="w-72" value={match?.id} onChange={(e) => setParams({ match: e.target.value }, { replace: true })}>
          {open.map((m) => <option key={m.id} value={m.id}>{matchName(m)}{m.status === 'live' ? ', live' : m.match_date ? ', ' + formatMatchDate(m.match_date) : ''}</option>)}</NativeSelect>}
        <Button disabled={busy} onClick={check}>{busy ? 'Checking' : 'Check again'}</Button>
      </PageHeader>
      {!server && <p role="status" className="text-warning">The server is not answering. This page updates on its own once it is back.</p>}
      {loaded && !match && <Band className="flex flex-wrap items-center justify-between gap-3"><p className="text-warning">There is no match to check. Create one, then its config, overlay and game data are checked too.</p>
        <Button asChild variant="outline"><Link to="/admin/matches/new">New match</Link></Button></Band>}
      {list && <Band><Checks title="Server PC" list={list} fix={fix}
        note={station?.app ? `The match is on ${station.name}. CS2 and OBS are checked there.` : !desktopApp?.checkPc && 'Open this page in the app on the main PC to check its OBS and console port too.' || undefined} /></Band>}
      {groups.map((g) => <Band key={g.station.id}><Checks title={g.station.name} note={g.station.match_id ? matchName(matches.find((m) => m.id === g.station.match_id) ?? match) : undefined} list={g.list} fix={fix} /></Band>)}
    </>
  );
}
