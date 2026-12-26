import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { desktopApp } from '@/config'
import { useToast } from '@/contexts/ToastContext'

export type Result = { ok: boolean; text: string } | undefined
/** Something that only the desktop app can do, on this PC. The app says how it went. */
export function AppButton({ label, failed, work, size }: { label: string; failed: string; work: () => Promise<Result>; size?: 'sm' }) {
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try {
      const result = await work()
      if (result?.text) showToast(result.text, result.ok ? 'success' : 'error')
    } catch { showToast(failed, 'error') } finally { setBusy(false) }
  }
  return <Button type="button" variant="outline" size={size} disabled={busy} onClick={run}>{label}</Button>
}

export function AddToObs({ id, size }: { id: string; size?: 'sm' }) {
  const add = desktopApp?.addToObs
  return add ? <AppButton label="Add to OBS" failed="OBS could not be set up." work={() => add(id)} size={size} /> : null
}

/** Starts CS2 with the console port for fixed observer keys, by default the one last used in the Director. */
export function StartCs2({ port, size }: { port?: number; size?: 'sm' }) {
  const start = desktopApp?.startCs2
  return start ? <AppButton label="Start CS2" failed="CS2 could not be started." size={size}
    work={() => start(port ?? (Number(localStorage.getItem('director.netcon')) || 2020))} /> : null
}
