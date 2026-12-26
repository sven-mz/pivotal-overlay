import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Field, FormPage, FormSection, SwitchField } from '@/components/admin/form';
import { LeaveGuard } from '@/components/admin/leave-guard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/contexts/ToastContext';

type Saved = { port: number; network: boolean; key: string; addresses: string[]; version: string; update: string };
/** What the app offers to this window only. */
const bridge = (window as unknown as { settings: {
  get: () => Promise<Saved>;
  /** Restarts the server if needed. Resolves to what went wrong, or to nothing. */
  save: (values: { port: number; network: boolean }) => Promise<string>;
  copy: (text: string) => Promise<void>;
  update: () => Promise<void>;
  onUpdate: (show: (label: string) => void) => () => void;
  station: () => Promise<void>;
  folder: () => Promise<void>;
} }).settings;

/** Something that is only shown here, with a button next to it. */
function Row({ label, children, action }: { label: string; children: ReactNode; action: ReactNode }) {
  return (
    <div className="flex w-full items-center justify-between gap-3">
      <div className="min-w-0"><p className="text-[13px] leading-[17px] text-muted-foreground">{label}</p><p className="font-semibold break-words">{children}</p></div>
      {action}
    </div>
  );
}

/** Settings of the desktop app on this PC, in a window of their own. */
export default function AppSettings() {
  const { showToast } = useToast();
  const [saved, setSaved] = useState<Saved>();
  /** What was changed here and is not saved. */
  const [draft, setDraft] = useState<{ port?: string; network?: boolean }>({});
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => bridge.get().then(setSaved), []);
  useEffect(() => {
    load();
    return bridge.onUpdate((update) => setSaved((old) => old && { ...old, update }));
  }, [load]);

  const port = draft.port ?? String(saved?.port ?? ''), network = draft.network ?? !!saved?.network;
  const dirty = !!saved && (port !== String(saved.port) || network !== saved.network);
  function close() {
    // The question about unsaved changes was answered already.
    flushSync(() => setDraft({}));
    window.close();
  }
  async function save() {
    setSaving(true);
    try {
      const problem = await bridge.save({ port: Number(port), network });
      if (problem) return showToast(problem, 'error');
      await load();
      setDraft({});
      showToast('Settings saved', 'success');
    } catch { showToast('Could not save the settings.', 'error'); } finally { setSaving(false); }
  }
  async function copy(text: string, done: string) {
    await bridge.copy(text);
    showToast(done, 'success');
  }
  const button = (text: string, onClick: () => unknown, disabled = false) =>
    <Button type="button" variant="outline" className="shrink-0" disabled={disabled} onClick={onClick}>{text}</Button>;

  return (
    <div className="app h-screen overflow-y-auto">
      <LeaveGuard />
      <div className="page">
        <FormPage title="Settings" onBack={close} dirty={dirty} saving={saving} loading={!saved} save="Save settings" onSave={save}>
          <FormSection title="Network" hint="Needed when OBS, CS2 or the Director runs on another PC. Only use it in a private network.">
            <SwitchField label="Let other PCs connect" hint="If Windows asks, allow private networks only." checked={network} onChange={(on) => setDraft((d) => ({ ...d, network: on }))} />
            {saved?.network && <>
              <Row label="Address" action={button('Copy address', () => copy(saved.addresses[0], 'Address copied'), !saved.addresses.length)}>{saved.addresses.join(', ') || 'This PC has no network connection.'}</Row>
              <Row label="Admin key" action={button('Copy admin key', () => copy(saved.key, 'Admin key copied'))}>Hidden</Row>
              <p className="text-[13px] leading-[17px] text-muted-foreground">Enter the address on the Stations page too. Other PCs ask for the admin key before they can change something.</p>
            </>}
          </FormSection>
          <FormSection title="Server" hint="Change the port only if another program uses it.">
            <Field id="port" label="Port" hint="Copy the OBS links and install the CS2 configs again after a change.">
              <Input type="number" required min={1024} max={65535} step={1} data-error="Use a port from 1024 to 65535." value={port} onChange={(e) => setDraft((d) => ({ ...d, port: e.target.value }))} />
            </Field>
          </FormSection>
          <FormSection title="This PC" hint="A station runs CS2 and OBS for a main PC in the same network.">
            <Row label="Used as" action={button('Use as station', bridge.station)}>Main PC</Row>
            <Row label="Recordings, images and backups" action={button('Open data folder', bridge.folder)}>Data folder</Row>
          </FormSection>
          <FormSection title="Version" hint="New versions are downloaded in the background.">
            <Row label="Installed" action={button(saved?.update ?? 'Check for updates', bridge.update)}>{saved?.version}</Row>
          </FormSection>
        </FormPage>
      </div>
    </div>
  );
}
