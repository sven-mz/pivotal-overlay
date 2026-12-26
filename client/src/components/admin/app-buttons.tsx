import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { consolePort, desktopApp } from '@/config'
import { useToast } from '@/contexts/ToastContext'

export type Result = { ok: boolean; text: string } | undefined
/** Something that only the desktop app can do, on this PC. The app says how it went. */
export function AppButton({ label, failed, work, size, onDone }: { label: string; failed: string; work: () => Promise<Result>; size?: 'sm'; onDone?: () => void }) {
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try {
      const result = await work()
      if (result?.text) showToast(result.text, result.ok ? 'success' : 'error')
    } catch { showToast(failed, 'error') } finally { setBusy(false); onDone?.() }
  }
  return <Button type="button" variant="outline" size={size} disabled={busy} onClick={run}>{label}</Button>
}

export function AddToObs({ id, ...rest }: { id: string; size?: 'sm'; onDone?: () => void }) {
  const add = desktopApp?.addToObs
  return add ? <AppButton label="Add to OBS" failed="OBS could not be set up." work={() => add(id)} {...rest} /> : null
}

/** Starts CS2 with the console port for fixed observer keys, by default the one last used in the Director. */
export function StartCs2({ port, ...rest }: { port?: number; size?: 'sm'; onDone?: () => void }) {
  const start = desktopApp?.startCs2
  return start ? <AppButton label="Start CS2" failed="CS2 could not be started." {...rest}
    work={() => start(port ?? consolePort())} /> : null
}
