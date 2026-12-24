const plain = (v: unknown) => v === undefined || v === null || v === '' ? '' : String(v);

/** Whether somebody else changed a record since a form loaded it. `was` holds the values the form started from.
    Without `was` nothing is checked, as for scripts that write directly. */
export function changedSince(row: object, was: unknown) {
  if (!was || typeof was !== 'object') return false;
  const now = row as Record<string, unknown>;
  return Object.entries(was).some(([key, value]) => key in now && plain(now[key]) !== plain(value));
}
/** `changed` tells the form to load the record again and to put its own changes on top. */
export const changedError = { error: 'Somebody else just changed this. Check it and save again.', changed: true };
/** For a delete that was asked about an older state. */
export const deleteError = { error: 'Somebody else just changed this. Check it and delete it again.' };
export const goneError = (kind: string) => ({ error: `This ${kind} no longer exists.` });
