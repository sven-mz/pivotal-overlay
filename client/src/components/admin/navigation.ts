import { Calendar, Clapperboard, LayoutDashboard, MonitorPlay, Radio, Trophy, Users } from 'lucide-react'

export interface NavTab {
  name: string
  /** First path segment below /admin */
  path: string
}

export interface NavSection {
  name: string
  icon: React.ComponentType<{ className?: string }>
  /** Set for a page without a submenu */
  href?: string
  tabs: NavTab[]
}

export const navigation: NavSection[] = [
  { name: 'Dashboard', icon: LayoutDashboard, href: '/admin/dashboard', tabs: [] },
  { name: 'Streams', icon: Radio, href: '/admin/streams', tabs: [] },
  { name: 'Matches', icon: Calendar, tabs: [
    { name: 'Live and upcoming', path: 'matches' },
    { name: 'Completed', path: 'completed' },
  ] },
  { name: 'Director', icon: Clapperboard, href: '/director/console', tabs: [] },
  { name: 'Tournaments', icon: Trophy, tabs: [
    { name: 'Events', path: 'tournaments' },
    { name: 'Rulesets', path: 'rulesets' },
    { name: 'Maps', path: 'maps' },
  ] },
  { name: 'Teams and players', icon: Users, tabs: [
    { name: 'Teams', path: 'teams' },
    { name: 'Players', path: 'players' },
  ] },
  { name: 'Broadcast', icon: MonitorPlay, tabs: [
    { name: 'Setup check', path: 'check' },
    { name: 'Stations', path: 'stations' },
    { name: 'Sponsors', path: 'sponsors' },
    { name: 'Cameras', path: 'cameras' },
    { name: 'HUD', path: 'huds' },
    { name: 'Backups', path: 'backups' },
  ] },
]

/** What a way back to a list is called. */
export function listName(pathname: string) {
  const path = pathname.split('/')[2]
  if (path === 'matches') return 'Matches'
  if (path === 'streams') return 'Streams'
  if (path === 'completed') return 'Completed matches'
  return navigation.flatMap(s => s.tabs).find(t => t.path === path)?.name ?? 'Back'
}

export function findSection(pathname: string) {
  const page = navigation.find(s => s.href && pathname.startsWith(s.href))
  if (page) return { section: page, tab: undefined }
  const path = pathname.split('/')[2]
  const here = (t: NavTab) => t.path === path
  const section = navigation.find(s => s.tabs.some(here))
  return { section, tab: section?.tabs.find(here) }
}
