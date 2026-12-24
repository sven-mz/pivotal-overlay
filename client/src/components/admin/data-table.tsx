import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp, Search } from 'lucide-react'
import { EmptyRow } from '@/components/admin/page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TableHead } from '@/components/ui/table'
import type { Sort } from '@/lib/table'
import { cn } from '@/lib/utils'

/** Shorter lists are read at a glance and get no search field. */
const SEARCH_FROM = 8

/** Column title that sorts the table. Only the current one has an arrow, others show theirs on hover. */
export function SortHead<K extends string>({ table, by, right, className, children }: {
  table: { sort?: Sort<K>; toggle: (by: K) => void }; by: NoInfer<K>; right?: boolean; className?: string; children: ReactNode
}) {
  const on = table.sort?.by === by, up = !!table.sort?.up, Icon = on && !up ? ArrowDown : ArrowUp
  return (
    <TableHead className={className} aria-sort={on ? (up ? 'ascending' : 'descending') : 'none'}>
      <button type="button" title="Sort" className={cn('group flex h-7 items-center gap-1 hover:text-foreground', right && 'ml-auto flex-row-reverse', on && 'font-semibold text-foreground')} onClick={() => table.toggle(by)}>
        {children}<Icon className={cn('size-3.5 shrink-0', !on && 'opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60')} />
      </button>
    </TableHead>
  )
}

type SearchState = { query: string; setQuery: (query: string) => void; active: boolean; total: number; found: unknown[] }

/**
 * Row above a table, for its `toolbar`: search field, further filters as `children` and the number of rows.
 * `shown` is the number of rows left by those filters, `onClear` resets them. `always` keeps the row for short lists.
 */
export function SearchBar({ search, kind, label, placeholder, shown = search.found.length, always, onClear = () => search.setQuery(''), children }: {
  search: SearchState; kind: string; label: string; placeholder: string; shown?: number; always?: boolean; onClear?: () => void; children?: ReactNode
}) {
  if (!always && search.total < SEARCH_FROM && !search.query) return null
  const { total } = search
  const all = total + ' ' + kind + (total === 1 ? '' : kind.endsWith('ch') ? 'es' : 's')
  return (
    <div className="-mt-1.5 -mb-1 flex flex-wrap items-center gap-3">
      <div className="relative w-[340px] max-w-full">
        <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
        <Input type="search" className="pl-9" aria-label={label} placeholder={placeholder} value={search.query} onChange={(e) => search.setQuery(e.target.value)} />
      </div>
      {children}
      <div className="ml-auto flex items-center gap-3">
        <span role="status" className="text-muted-foreground">{!!total && (shown < total ? shown + ' of ' : '') + all}</span>
        {shown < total && <Button variant="outline" size="sm" onClick={onClear}>Clear filters</Button>}
      </div>
    </div>
  )
}

/** Shown in place of the rows when the filters leave none. */
export function NothingFound({ columns, kind, onClear }: { columns: number; kind: string; onClear: () => void }) {
  return <EmptyRow columns={columns}><span className="flex flex-col items-center gap-2.5">No {kind} found.<Button variant="outline" onClick={onClear}>Clear filters</Button></span></EmptyRow>
}

export function Pager({ table: { page, pages, total, from, to, setPage } }: {
  table: { page: number; pages: number; total: number; from: number; to: number; setPage: (page: number) => void }
}) {
  if (pages < 2) return null
  return (
    <nav aria-label="Pages" className="pager band flex items-center justify-end gap-2.5">
      <span role="status" className="mr-1 text-muted-foreground">{from} to {to} of {total}</span>
      <Button variant="outline" size="sm" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
      <Button variant="outline" size="sm" disabled={page === pages - 1} onClick={() => setPage(page + 1)}>Next</Button>
    </nav>
  )
}
