export type Value = string | number | null | undefined;
export type Sort<K extends string = string> = { by: K; up: boolean };

const blank = (v: Value) => v == null || v === '';

/** True when every word of the query is somewhere in the values, each in any of them. */
export function matches(query: string, values: Value[]) {
  const text = values.filter((v) => !blank(v)).join('\n').toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

/** A sorted copy. Empty values stay at the end in both directions, equal ones keep their order. */
export function sortRows<T>(rows: T[], value: (row: T) => Value, up: boolean) {
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (blank(x) || blank(y)) return Number(blank(x)) - Number(blank(y));
    const order = typeof x === 'number' && typeof y === 'number' ? x - y
      : String(x).localeCompare(String(y), 'en', { sensitivity: 'base', numeric: true });
    return up ? order : -order;
  });
}

/** Sort after a click on a column: the same one turns around, a new one starts with A or with the highest number. */
export function nextSort<T, K extends string>(sort: Sort<K> | undefined, by: K, rows: T[], value: (row: T) => Value): Sort<K> {
  if (sort?.by === by) return { by, up: !sort.up };
  return { by, up: typeof rows.map(value).find((v) => !blank(v)) !== 'number' };
}
