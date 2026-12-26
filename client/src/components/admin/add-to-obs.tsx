import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { desktopApp } from '@/config'
import { useToast } from '@/contexts/ToastContext'

/** Adds the overlay to the OBS of this PC. Only the desktop app can do that. */
export function AddToObs({ id, size }: { id: string; size?: 'sm' }) {
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const add = desktopApp?.addToObs
  if (!add) return null
  async function run() {
    setBusy(true)
    try {
      const result = await add!(id)
      if (result?.text) showToast(result.text, result.ok ? 'success' : 'error')
    } catch { showToast('OBS could not be set up.', 'error') } finally { setBusy(false) }
  }
  return <Button type="button" variant="outline" size={size} disabled={busy} onClick={run}>Add to OBS</Button>
}
