import { useState } from 'react';
import { matches, nextSort, sortRows, type Sort, type Value } from '@/lib/table';

/** Rows that contain every word of the query. `text` lists the values to look in. */
export function useSearch<T>(rows: T[] | undefined, text: (row: T) => Value[], initial = '') {
  const [query, setQuery] = useState(initial);
  const active = !!query.trim();
  const all = rows ?? [];
  return { query, setQuery, active, total: all.length, found: active ? all.filter((r) => matches(query.trim(), text(r))) : all };
}

/** Rows on one page, the same for every table. */
const SIZE = 25;

/**
 * Sorting by column and pages, to be shown with a Pager. Without `initial` the rows keep their order until a column is clicked.
 * A new `filter` goes back to the first page.
 */
export function useTable<T, K extends string>(rows: T[], columns: Record<K, (row: T) => Value>,
  { initial, filter = '' }: { initial?: Sort<NoInfer<K>>; filter?: string } = {}) {
  const [sort, setSort] = useState<Sort<K> | undefined>(initial);
  const [place, setPlace] = useState({ filter, page: 0 });
  const pages = Math.max(1, Math.ceil(rows.length / SIZE));
  const page = place.filter === filter ? Math.min(place.page, pages - 1) : 0;
  const setPage = (next: number) => setPlace({ filter, page: next });
  const sorted = sort && columns[sort.by] ? sortRows(rows, columns[sort.by], sort.up) : rows;
  return {
    rows: sorted.slice(page * SIZE, (page + 1) * SIZE),
    sort, page, pages, setPage, total: rows.length, from: page * SIZE + 1, to: Math.min(rows.length, (page + 1) * SIZE),
    toggle: (by: K) => { setSort(nextSort(sort, by, rows, columns[by])); setPage(0); },
  };
}
