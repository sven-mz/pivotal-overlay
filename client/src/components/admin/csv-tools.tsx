import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useToast } from '@/contexts/ToastContext'
import { decode, download, parseCsv, toCsv, type Parsed } from '@/lib/csv'
import { isAxiosError } from 'axios'
import { apiError, type Bulk, type Plan } from '@/services/api'

const LIMIT = 300

/** Import with a check before anything is saved, and an export in the same columns. */
export default function CsvTools({ kind, columns, rows, read, save, onSaved, children }: {
  kind: string; columns: string[]; rows: unknown[][]; children: ReactNode
  read: (table: string[][]) => Parsed | Promise<Parsed>; save: (rows: object[], bulk: Bulk) => Promise<{ data: Plan }>; onSaved: () => void
}) {
  const { showToast } = useToast()
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState('')
  const [found, setFound] = useState<Parsed>()
  const [plan, setPlan] = useState<Plan>()
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const count = (n: number) => n + ' ' + kind + (n === 1 ? '' : 's')
  const good = found?.rows.length ?? 0

  async function choose(chosen?: File) {
    if (!chosen) return
    setFile(chosen.name)
    setFound(undefined); setPlan(undefined); setProblem(''); setBusy(true)
    try {
      const next = await read(parseCsv(decode(await chosen.arrayBuffer())))
      if (next.rows.length && next.rows.length <= LIMIT) {
        try { setPlan((await save(next.rows, { check: true })).data) }
        catch (error) { setProblem(apiError(error, 'The server could not check the file. Choose it again.')) }
      }
      setFound(next)
    } catch { setFound({ rows: [], errors: ['The file could not be read.'] }) }
    finally { setBusy(false) }
  }
  async function run() {
    setBusy(true)
    try {
      const { data } = await save(found!.rows, { plan })
      showToast(`${count(data.created)} created, ${data.updated} updated`, 'success')
      setOpen(false)
      onSaved()
    } catch (error) {
      if (isAxiosError(error) && error.response?.data?.plan) setPlan(error.response.data.plan)
      showToast(apiError(error, 'Could not import the file. Nothing was saved.'), 'error')
    }
    finally { setBusy(false) }
  }
  return (
    <>
      <Button variant="outline" onClick={() => { setFound(undefined); setPlan(undefined); setProblem(''); setFile(''); setOpen(true) }}>Import CSV</Button>
      <Button variant="outline" onClick={() => download(kind + 's.csv', toCsv([columns, ...rows]), 'text/csv')}>Export CSV</Button>
      {/* An import that has started cannot be stopped, so the window stays until it is done. */}
      <Dialog open={open} onOpenChange={(on) => { if (!busy) setOpen(on) }}>
        <DialogContent className="app">
          <DialogHeader>
            <DialogTitle>Import {kind}s</DialogTitle>
            <DialogDescription>Columns: {columns.join(', ')}. {children}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button asChild variant="outline"><label className="focus-within:outline-2 focus-within:outline-ring">{file ? 'Choose another file' : 'Choose file'}
              <input type="file" className="sr-only" accept=".csv,.txt,text/csv" disabled={busy} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} /></label></Button>
            {file ? <span className="min-w-0 truncate">{file}</span>
              : <Button variant="ghost" onClick={() => download(kind + 's-template.csv', toCsv([columns]), 'text/csv')}>Download template</Button>}
          </div>
          {found && <div role="status" className="grid gap-1.5">
            <p className="font-semibold">{good > LIMIT ? `${count(good)} found. Split the file, at most ${LIMIT} fit in one import.` : plan ? `${count(good)}: ${plan.created} new, ${plan.updated} existing` : good && !problem ? count(good) : 'Nothing to import'}</p>
            {problem && <p className="text-warning">{problem}</p>}
            {plan && plan.updated > 0 && (plan.changes.length ? <><p>Changes to existing {kind}s:</p>
              <ul className="max-h-40 overflow-y-auto">{plan.changes.map((c) => <li key={c}>{c}</li>)}</ul></>
              : <p className="text-muted-foreground">The existing ones stay as they are.</p>)}
            {!!found.errors.length && <ul className="max-h-40 overflow-y-auto text-warning">{found.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
            {!!found.errors.length && good > 0 && <p className="text-muted-foreground">These entries are left out.</p>}
          </div>}
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={busy || !plan} onClick={run}>{busy ? plan ? 'Importing' : 'Checking' : 'Import'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
