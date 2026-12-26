import { useEffect, useState } from 'react';
import { AppButton, type Result } from '@/components/admin/app-buttons';
import { Field, FormPage, FormSection } from '@/components/admin/form';
import { Band, PageHeader } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/contexts/ToastContext';
import { Row } from './Row';

type State = {
  mode?: 'main' | 'station'; paired: boolean; server?: string; version: string; update: string;
  station: { online: boolean; /** The main PC does not know the secret. */ unknown?: boolean; name?: string; match?: string; live?: boolean; age: number | null };
  pc: { cs2: boolean; obs: boolean; restart: boolean; problem?: string };
};
/** What the app offers to this window only. */
const bridge = (window as unknown as { pc: {
  get: () => Promise<State>;
  onChange: (show: (state: State) => void) => () => void;
  choose: (mode: 'main' | 'station') => Promise<void>;
  /** Resolves to what went wrong, or to nothing. */
  pair: (address: string, code: string) => Promise<string>;
  unpair: () => Promise<void>;
  copy: (what: 'overlay' | 'dock') => Promise<void>;
  addToObs: () => Promise<Result>;
  startCs2: () => Promise<Result>;
  update: () => Promise<void>;
} }).pc;

/** The first start: what this PC is for. */
function Choose() {
  return (
    <>
      <PageHeader title="What is this PC for?" />
      <Band className="!py-0">
        <FormSection title="Main PC" hint="Choose this if you only use one PC.">
          <Row label="Runs" action={<Button onClick={() => bridge.choose('main')}>Use as main PC</Button>}>Overlay, admin and Director</Row>
        </FormSection>
        <FormSection title="Station" hint="For a main PC in the same network. It gets its CS2 config from there.">
          <Row label="Runs" action={<Button variant="outline" onClick={() => bridge.choose('station')}>Use as station</Button>}>CS2 and OBS</Row>
        </FormSection>
      </Band>
    </>
  );
}

/** The role and the version, below everything a station shows. */
function AppSections({ state }: { state: State }) {
  return (
    <>
      <FormSection title="This PC" hint="A main PC runs the overlay, the admin and the Director itself.">
        <Row label="Used as" action={<Button type="button" variant="outline" onClick={() => bridge.choose('main')}>Use as main PC</Button>}>Station</Row>
      </FormSection>
      <FormSection title="Version" hint="New versions are downloaded in the background.">
        <Row label="Installed" action={<Button type="button" variant="outline" onClick={bridge.update}>{state.update}</Button>}>{state.version}</Row>
      </FormSection>
    </>
  );
}

function Pair({ state }: { state: State }) {
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function connect() {
    setBusy(true);
    setProblem('');
    try { setProblem(await bridge.pair(address, code)); }
    catch { setProblem('Could not connect.'); } finally { setBusy(false); }
  }
  return (
    <FormPage title="Connect this station" dirty={false} saving={busy} note={busy ? 'Connecting' : 'Not connected'} save="Connect" onSave={connect}>
      <FormSection title="Main PC" hint="Open Stations there and press Pair station PC. It shows both.">
        <Field id="address" label="Address"><Input required autoComplete="off" spellCheck={false} placeholder="192.168.1.20:3000" value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
        <Field id="code" label="Code"><Input required autoComplete="off" spellCheck={false} maxLength={10} className="tracking-widest uppercase" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        {problem && <p role="alert" className="w-full text-warning">{problem}</p>}
      </FormSection>
      <AppSections state={state} />
    </FormPage>
  );
}

function Status({ state }: { state: State }) {
  const { showToast } = useToast();
  const { station, pc } = state;
  const fresh = station.age !== null && station.age <= 6000;
  async function copy(what: 'overlay' | 'dock', done: string) {
    await bridge.copy(what);
    showToast(done, 'success');
  }
  return (
    <>
      <PageHeader title={station.name ?? 'Station'} />
      <Band className="!py-0">
        <FormSection title="Main PC" hint="The match is chosen there, on the Stations page.">
          <Row label="Connection" bad={!station.online} action={<Button variant="outline" onClick={bridge.unpair}>Disconnect</Button>}>
            {station.online ? 'Connected' : station.unknown ? 'Does not know this station. Choose Disconnect and pair it again if that stays.' : `No answer from ${state.server?.replace('http://', '')}`}
          </Row>
          <Row label="Match">{station.online ? station.match || 'None chosen on the main PC' : 'Unknown'}</Row>
        </FormSection>
        <FormSection title="CS2" hint="The app installs the config by itself.">
          <Row label="Game" bad={!!pc.problem || pc.restart} action={<AppButton label="Start CS2" failed="CS2 could not be started." work={bridge.startCs2} />}>
            {pc.problem ?? (pc.restart ? 'Restart CS2, it has a new config' : pc.cs2 ? 'Runs' : 'Closed')}
          </Row>
          <Row label="Game data" bad={station.online && station.live && !fresh}>{!station.online ? 'Unknown' : fresh ? 'Arrives on the main PC' : 'None'}</Row>
        </FormSection>
        <FormSection title="OBS" hint="Open the scene for the match in OBS, then add the overlay once. The dock is a Director for this station inside OBS.">
          <Row label="Program" action={<AppButton label="Add to OBS" failed="OBS could not be set up." work={bridge.addToObs} />}>{pc.obs ? 'Runs' : 'Closed'}</Row>
          <Row label="Links" action={<>
            <Button variant="outline" onClick={() => copy('overlay', 'OBS link copied')}>Copy OBS link</Button>
            <Button variant="outline" onClick={() => copy('dock', 'Dock link copied')}>Copy dock link</Button>
          </>}>Overlay and dock</Row>
        </FormSection>
        <AppSections state={state} />
      </Band>
    </>
  );
}

/** The window that asks what this PC is for, and shows a station how it is. */
export default function ThisPc() {
  const [state, setState] = useState<State>();
  useEffect(() => {
    bridge.get().then(setState);
    return bridge.onChange(setState);
  }, []);
  if (!state) return null;
  return !state.mode ? <Choose /> : state.paired ? <Status state={state} /> : <Pair state={state} />;
}
