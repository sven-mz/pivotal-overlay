export type Value = string | boolean;
/** One changed field: what was saved when the change began, and what was entered. */
export type Edit = { from: Value; to: Value };
export type Edits = Record<string, Edit>;

/** Numbers are typed as text, so "08" is the same as "8". An empty field is no 0. */
export const same = (a: Value, b: Value) => a === b || (typeof a === 'string' && typeof b === 'string' && a.trim() !== '' && b.trim() !== '' && Number(a) === Number(b));
export const withEdit = (edits: Edits, key: string, saved: Value, to: Value): Edits => ({ ...edits, [key]: { from: edits[key]?.from ?? saved, to } });
/** Without the changes that are saved by now. Returns the same object when there are none. */
export function open(edits: Edits, saved: (key: string) => Value): Edits {
  const left = Object.entries(edits).filter(([key, e]) => !same(e.to, saved(key)));
  return left.length === Object.keys(edits).length ? edits : Object.fromEntries(left);
}
/** The changed fields that somebody else has saved with another value since. */
export const clashes = (edits: Edits, saved: (key: string) => Value) => Object.keys(edits).filter((key) => !same(edits[key].from, saved(key)) && !same(edits[key].to, saved(key)));
