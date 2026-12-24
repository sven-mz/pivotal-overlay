import { useState, type HTMLAttributes, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronLeft, Trash2 } from 'lucide-react'
import ServerImage from '@/components/ServerImage'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { TableCell, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { listName } from './navigation'

/** Title row of every page. `back` turns it into a detail page. */
export function PageHeader({ title, note, back, onBack, children }: { title: string; note?: ReactNode; back?: string; onBack?: () => void; children?: ReactNode }) {
  return (
    <div>
      <BackLink to={back} onClick={onBack} />
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <h1 className="text-[26px] leading-8 font-bold">{title}</h1>
          {note && <span className="text-muted-foreground">{note}</span>}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2.5">{children}</div>}
      </div>
    </div>
  )
}

/** Names the list it leads back to. */
export function BackLink({ to, onClick }: { to?: string; onClick?: () => void }) {
  const { pathname } = useLocation()
  const look = '-ml-1 mb-1.5 flex w-fit items-center gap-1 rounded-sm pr-1 text-muted-foreground hover:text-foreground'
  const text = <><ChevronLeft aria-hidden className="size-4" />{listName(to ?? pathname)}</>
  return to ? <Link to={to} className={look}>{text}</Link>
    : onClick ? <button type="button" onClick={onClick} className={look}>{text}</button> : null
}

/** An area of the page in the panel tone, from edge to edge. */
export function Band({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('band', className)} {...props} />
}

/** What a page shows when it has nothing to list. */
export function EmptyBand({ children }: { children: ReactNode }) {
  return <Band className="flex flex-col items-center gap-3 !py-12 text-center text-muted-foreground">{children}</Band>
}

/** Title row of a further list on the same page. */
export function SectionHeader({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {note && <span className="text-muted-foreground">{note}</span>}
      </div>
      {children}
    </div>
  )
}

/** Logo of a team or icon of a map. Many team logos are black, so they sit on a light plate. */
export function TeamLogo({ url, size = 22 }: { url?: string | null; size?: number }) {
  const style = { width: size, height: size }
  const blank = <span style={style} className="shrink-0 rounded-sm bg-muted" />
  return url
    ? <ServerImage url={url} fallback={blank} style={style} className="shrink-0 rounded-sm bg-[#e9ebef] object-contain p-0.5" />
    : blank
}

export function EmptyRow({ columns, children }: { columns: number; children: ReactNode }) {
  return <TableRow className="hover:bg-transparent"><TableCell colSpan={columns} className="py-10 text-center whitespace-normal text-muted-foreground">{children}</TableCell></TableRow>
}

export function ConfirmDialog({ open, onOpenChange, title, children, action, onConfirm }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; children: ReactNode; /** Without it there is only something to read. */ action?: string; onConfirm: () => unknown
}) {
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try { await onConfirm() } finally { setBusy(false); onOpenChange(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="app">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{children}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>{action ? 'Cancel' : 'Close'}</Button>
          {action && <Button variant="destructive" disabled={busy} onClick={run}>{action}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A button to edit and a trash can to delete. `children` are further buttons in front of them.
    `used` says why the row cannot be deleted now, in place of the question. */
export function RowActions({ name, kind, edit, onEdit, onDelete, warning = 'This cannot be undone.', used, children }: {
  name: string; kind: string; edit?: string; onEdit?: () => void; onDelete: () => unknown; warning?: string; used?: string; children?: ReactNode
}) {
  const [asking, ask] = useState(false)
  const editing = { 'aria-label': 'Edit ' + name }
  return (
    <div className="flex items-center justify-end gap-1.5">
      {children}
      {edit ? <Button asChild variant="outline" size="sm"><Link to={edit} {...editing}>Edit</Link></Button>
        : <Button variant="outline" size="sm" {...editing} onClick={onEdit}>Edit</Button>}
      <Button variant="ghost" size="icon" className="-mr-2 size-8 text-muted-foreground hover:text-destructive" aria-label={'Delete ' + name} title="Delete" onClick={() => ask(true)}><Trash2 /></Button>
      <ConfirmDialog open={asking} onOpenChange={ask} title={used ? name + ' is in use' : 'Delete ' + name + '?'} action={used ? undefined : 'Delete ' + kind} onConfirm={onDelete}>{used || warning}</ConfirmDialog>
    </div>
  )
}

/** One choice out of a few, side by side. */
export function Segmented<T extends string>({ label, value, options, onChange, disabled, id }: {
  label: string; value: T; options: { value: T; name: string }[]; onChange: (value: T) => void; disabled?: boolean; id?: string
}) {
  return (
    <div role="group" aria-label={label} id={id} className="flex h-(--control) gap-0.5 rounded-md bg-track p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" disabled={disabled} aria-pressed={o.value === value} onClick={() => onChange(o.value)}
          className={cn('flex-1 rounded-[5px] px-2 text-[15px] font-semibold disabled:opacity-50', o.value === value ? 'bg-primary text-primary-foreground' : 'hover:bg-border')}>
          {o.name}
        </button>
      ))}
    </div>
  )
}
