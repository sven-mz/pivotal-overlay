import { useCallback, useEffect, useRef, useState } from 'react';
import { FileButton } from '@/components/admin/file-button';
import { Band, ConfirmDialog, EmptyRow, PageHeader, SectionHeader } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/contexts/ToastContext';
import { formatMatchDate } from '@/lib/dates';
import { retry } from '@/lib/retry';
import { apiError, backupsApi, liveQuestion, startDownload, type Backups as State, type Contents } from '@/services/api';

const reasons = { start: 'Start of the server', map: 'End of a map', recovery: 'Before a score recovery', restore: 'Before a restore' };
/** What to go back to, and the words for it. */
type Choice = { body: { file: string } | { import: string }; title: string; text: string; action: string };
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : one.endsWith('ch') ? 'es' : 's'}`;
const day = (time: number | string) => formatMatchDate(new Date(time).toISOString().slice(0, 19));

/** Goes back to an earlier database, and moves the whole data folder as one file. */
export default function Backups() {
  const { showToast } = useToast();
  const [state, setState] = useState<State>();
  const [choice, choose] = useState<Choice>();
  /** The question about a live match, which comes after the first one. */
  const [live, setLive] = useState<{ choice: Choice; text: string }>();
  const [recordings, withRecordings] = useState(false);
  const [busy, setBusy] = useState<'export' | 'import' | 'restore'>();
  const load = useCallback((done: (state: State) => void) => retry(async () => (await backupsApi.getAll()).data, done, undefined, 1000), []);
  const stop = useRef<() => void>(undefined);
  useEffect(() => { stop.current = load(setState); return () => stop.current?.(); }, [load]);

  async function restore(wanted: Choice, known = false) {
    setBusy('restore');
    const before = state?.run;
    try {
      const { data } = await backupsApi.restore({ ...wanted.body, live: known });
      if (!data.restarts) showToast('The server has stopped. Start it again, then the restored data is there.', 'success');
      const wait = () => {
        stop.current = load((now) => {
          // The old server can still answer once.
          if (now.run === before) { window.setTimeout(wait, 500); return; }
          setState(now); setBusy(undefined);
          showToast(now.error ?? 'The data is restored.', now.error ? 'error' : 'success');
        });
      };
      wait();
    } catch (error) {
      setBusy(undefined);
      const text = liveQuestion(error);
      if (text) setLive({ choice: wanted, text });
      else showToast(apiError(error, 'Could not restore. Nothing was changed.'), 'error');
    }
  }
  async function save() {
    setBusy('export');
    try { await startDownload('/backups/export', { recordings }); } catch (error) { showToast(apiError(error, 'The export could not be made.'), 'error'); } finally { setBusy(undefined); }
  }
  async function read([file]: File[]) {
    setBusy('import');
    try { const { data } = await backupsApi.read(file); choose(imported(data)); } catch (error) { showToast(apiError(error, 'The file could not be read.'), 'error'); } finally { setBusy(undefined); }
  }
  const imported = (c: Contents): Choice => ({ body: { import: c.id }, title: 'Replace the data with this export?', action: 'Replace data',
    text: `It is from ${day(c.created)} and has ${count(c.matches, 'match')}, ${count(c.teams, 'team')}, ${count(c.images, 'image')}, ${count(c.huds.length, 'HUD')} and ${count(c.recordings, 'recording')}. Matches, teams and settings of now are replaced. They are saved as a backup first. Images, recordings and other HUDs stay, and a HUD that differs is kept next to the backups. The server restarts, and the overlay is gone for a few seconds.` });

  return (
    <>
      <PageHeader title="Backups" note={busy === 'restore' ? 'Restoring. The server restarts.' : undefined} />
      <Table band className="min-w-[640px] table-fixed">
        <TableHeader><TableRow><TableHead className="w-[30%]">Time</TableHead><TableHead>Made at</TableHead><TableHead className="w-[15%]">Size</TableHead><TableHead className="w-[15%] text-right">Actions</TableHead></TableRow></TableHeader>
        <TableBody>
          {!state?.list.length && <EmptyRow columns={4}>{state ? 'No backup yet. The server makes one at every start, after every map and before every score recovery.' : 'Loading backups'}</EmptyRow>}
          {state?.list.map((b) => (
            <TableRow key={b.file}>
              <TableCell className="font-semibold">{day(b.time)}</TableCell>
              <TableCell>{reasons[b.reason]}</TableCell>
              <TableCell>{(b.size / 1e6).toFixed(1)} MB</TableCell>
              <TableCell className="text-right"><Button variant="outline" size="sm" disabled={!!busy} aria-label={'Restore ' + day(b.time)}
                onClick={() => choose({ body: { file: b.file }, title: `Go back to ${day(b.time)}?`, action: 'Restore backup',
                  text: 'Matches, teams, results and settings go back to that time. What changed since is saved as a backup first. Images, HUD folders and recordings stay as they are. The server restarts, and the overlay is gone for a few seconds.' })}>Restore</Button></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Band>
        <SectionHeader title="Export and import" />
        <p className="mt-1 max-w-[720px] text-muted-foreground">One file with the database, uploaded images and HUD folders, to keep on another disk or to move to another PC. Keep it private: it holds the tokens of the CS2 configs and stations. The admin key is not in it.</p>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
          <Button disabled={!!busy} onClick={save}>{busy === 'export' ? 'Preparing' : 'Export data'}</Button>
          <label className="flex cursor-pointer items-center gap-2.5"><Switch checked={recordings} disabled={!!busy} onCheckedChange={withRecordings} />With recordings</label>
          <FileButton accept=".gz" disabled={!!busy} onFiles={read}>{busy === 'import' ? 'Reading the file' : 'Import data'}</FileButton>
        </div>
      </Band>
      <ConfirmDialog open={!!choice} onOpenChange={(on) => { if (!on) choose(undefined); }} title={choice?.title ?? ''} action={choice?.action} onConfirm={() => choice && restore(choice)}>{choice?.text}</ConfirmDialog>
      <ConfirmDialog open={!!live} onOpenChange={(on) => { if (!on) setLive(undefined); }} title="Restart during a live match?" action="Restart anyway" onConfirm={() => live && restore(live.choice, true)}>{live?.text}</ConfirmDialog>
    </>
  );
}
