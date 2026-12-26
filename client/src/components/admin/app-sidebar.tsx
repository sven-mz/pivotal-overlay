import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, HelpCircle, Moon, PanelLeftClose, PanelLeftOpen, Settings, Sun } from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '@/components/ui/sidebar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { useSidebar } from '@/components/ui/sidebar-context'
import { useLive } from '@/contexts/LiveContext'
import { useTheme } from '@/hooks/useTheme'
import { listPath } from '@/lib/match'
import { cn } from '@/lib/utils'
import { inApp, openAppSettings } from '@/config'
import { findSection, navigation, type NavSection } from './navigation'

export function AppSidebar() {
  const { pathname } = useLocation()
  const { open, isMobile, setOpenMobile, toggleSidebar } = useSidebar()
  const { theme, toggle: switchTheme } = useTheme()
  const other = theme === 'light' ? 'Dark mode' : 'Light mode'
  const { matches } = useLive()
  // The pages of a completed match belong to the completed list.
  const match = matches.find((m) => pathname.startsWith(`/admin/matches/${m.id}/`))
  const { section: current, tab } = findSection(match ? listPath(match) : pathname)
  const wide = open || isMobile
  // The current section is open until the user folds it or opens another one.
  const [choice, choose] = useState<{ at?: string; name: string }>()
  const unfolded = choice && choice.at === current?.name ? choice.name : current?.name
  const close = () => setOpenMobile(false)
  const Toggle = open ? PanelLeftClose : PanelLeftOpen
  const toggle = (
    <Button variant="ghost" size="icon" className="size-8 shrink-0 text-muted-foreground" onClick={toggleSidebar}
      aria-label={open ? 'Collapse menu' : 'Expand menu'} title={open ? 'Collapse menu' : 'Expand menu'}>
      <Toggle />
    </Button>
  )

  function item(section: NavSection) {
    const Icon = section.icon
    const active = section === current
    if (section.href) return (
      <SidebarMenuButton asChild isActive={active} tooltip={section.name}>
        <Link to={section.href} onClick={close}><Icon /><span>{section.name}</span></Link>
      </SidebarMenuButton>
    )
    if (!wide) return (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton isActive={active} aria-label={section.name} title={section.name}><Icon /></SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" className="app min-w-44">
          <DropdownMenuLabel className="font-bold">{section.name}</DropdownMenuLabel>
          {section.tabs.map((t) => (
            <DropdownMenuItem key={t.path} asChild className={cn(t === tab && 'font-semibold text-accent-foreground')}>
              <Link to={'/admin/' + t.path} aria-current={t === tab ? 'page' : undefined}>{t.name}</Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    )
    const shown = unfolded === section.name
    return (
      <>
        <SidebarMenuButton isActive={active} aria-expanded={shown}
          onClick={() => choose({ at: current?.name, name: shown ? '' : section.name })}>
          <Icon /><span className="flex-1">{section.name}</span>
          <ChevronRight className={cn('!size-3.5 transition-transform', shown && 'rotate-90')} />
        </SidebarMenuButton>
        {shown && (
          <SidebarMenuSub>
            {section.tabs.map((t) => (
              <SidebarMenuSubItem key={t.path}>
                <SidebarMenuSubButton asChild isActive={t === tab}>
                  <Link to={'/admin/' + t.path} onClick={close} aria-current={t === tab ? 'page' : undefined}><span>{t.name}</span></Link>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        )}
      </>
    )
  }

  return (
    <Sidebar variant="sidebar" collapsible="icon">
      <div className="flex h-14 shrink-0 items-center gap-2.5 pr-2 pl-[18px]">
        <img src="/logo.svg" alt="" className="-mx-0.5 size-[22px] shrink-0" />
        {wide && <span className="flex-1 font-display text-xl font-extrabold">Pivotal</span>}
      </div>
      <SidebarContent className="p-2">
        <nav aria-label="Main">
          <SidebarMenu className="gap-0.5">
            {navigation.map((section) => <SidebarMenuItem key={section.name}>{item(section)}</SidebarMenuItem>)}
          </SidebarMenu>
        </nav>
      </SidebarContent>
      <SidebarFooter className={cn('gap-1', wide ? 'flex-row items-end' : 'items-center')}>
        <SidebarMenu className="min-w-0 flex-1">
          {inApp && <SidebarMenuItem>
            <SidebarMenuButton size="sm" tooltip="Settings" onClick={() => { close(); openAppSettings() }}><Settings /><span>Settings</span></SidebarMenuButton>
          </SidebarMenuItem>}
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="sm" isActive={pathname === '/admin/help'} tooltip="Help">
              <Link to="/admin/help" onClick={close}><HelpCircle /><span>Help</span></Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton size="sm" tooltip={other} onClick={switchTheme}>
              {theme === 'light' ? <Moon /> : <Sun />}<span>{other}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        {!isMobile && toggle}
      </SidebarFooter>
    </Sidebar>
  )
}
