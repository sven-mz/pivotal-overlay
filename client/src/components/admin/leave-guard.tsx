import { useEffect, useRef } from 'react'
import { useBlocker } from 'react-router-dom'
import { hasUnsaved } from '@/lib/unsaved'
import { ConfirmDialog } from './page'

/** Question before unsaved changes are dropped. */
export function LeaveDialog({ open, onOpenChange, onLeave }: { open: boolean; onOpenChange: (open: boolean) => void; onLeave: () => void }) {
  return <ConfirmDialog open={open} onOpenChange={onOpenChange} title="Leave without saving?" action="Leave" onConfirm={onLeave}>Your changes on this page are not saved.</ConfirmDialog>
}

/** Stops links, the back button and closing the tab while a form has unsaved changes. Without `closing` the window can always be closed, as a dock with OBS. */
export function LeaveGuard({ closing = true }: { closing?: boolean }) {
  const left = useRef(false)
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => hasUnsaved() && currentLocation.pathname !== nextLocation.pathname
    // Going back can reach a page that was once opened after saving.
    && !(historyAction !== 'POP' && nextLocation.state?.saved))
  useEffect(() => {
    if (!closing) return
    const ask = (e: BeforeUnloadEvent) => { if (hasUnsaved()) e.preventDefault() }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [closing])
  return <LeaveDialog open={blocker.state === 'blocked'} onLeave={() => { left.current = true; blocker.proceed?.() }}
    onOpenChange={(open) => {
      if (!open && !left.current) blocker.reset?.()
      left.current = false
    }} />
}
