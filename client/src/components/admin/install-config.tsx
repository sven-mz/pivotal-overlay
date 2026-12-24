import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/contexts/ToastContext'
import { serverPC } from '@/lib/address'
import { apiError, liveQuestion } from '@/services/api'
import { ConfirmDialog } from './page'

/** Installs a CS2 config on the server PC. It replaces the one that is there, so a live match that needs that one is asked about. */
export function InstallConfig({ install, label = 'Install config', size }: { install: (live: boolean) => Promise<unknown>; label?: string; size?: 'sm' }) {
  const { showToast } = useToast()
  const [question, ask] = useState<string>()
  const [busy, setBusy] = useState(false)
  async function run(live = false) {
    setBusy(true)
    try {
      await install(live)
      showToast(`CS2 config installed on ${serverPC}. Restart CS2 there if it is running.`, 'success')
    } catch (error) {
      const text = liveQuestion(error)
      if (text) ask(text)
      else showToast(apiError(error, 'Could not install the CS2 config. Check the admin key and server.'), 'error')
    } finally { setBusy(false) }
  }
  return (
    <>
      <Button type="button" variant="outline" size={size} disabled={busy} onClick={() => run()}>{label}</Button>
      <ConfirmDialog open={!!question} onOpenChange={(on) => { if (!on) ask(undefined) }} title="Replace the CS2 config?" action="Replace config" onConfirm={() => run(true)}>{question}</ConfirmDialog>
    </>
  )
}
