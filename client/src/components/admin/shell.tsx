import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { LiveProvider } from '@/contexts/LiveProvider'
import { AppSidebar } from './app-sidebar'
import { LeaveGuard } from './leave-guard'
import { OnAirBar } from './on-air-bar'

const STORAGE = 'pivotal-menu'

/** Menu and on-air bar around every admin page. The Director has a window of its own. */
export function Shell() {
  const [open, setOpen] = useState(() => {
    const saved = localStorage.getItem(STORAGE)
    return saved === 'open' || (saved !== 'closed' && window.innerWidth >= 1024)
  })
  function remember(value: boolean) {
    setOpen(value)
    localStorage.setItem(STORAGE, value ? 'open' : 'closed')
  }
  return (
    <LiveProvider>
      <SidebarProvider open={open} onOpenChange={remember}>
        <AppSidebar />
        <LeaveGuard />
        <SidebarInset>
          <OnAirBar />
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="page"><Outlet /></div>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </LiveProvider>
  )
}
