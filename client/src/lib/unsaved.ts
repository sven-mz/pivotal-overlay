import { useEffect } from 'react';

const open = new Set<symbol>();
/** Whether any form on the page has changes that are not saved. */
export const hasUnsaved = () => open.size > 0;
/** For `navigate` right after saving or deleting, and for buttons that mean to drop the changes. */
export const leaving = { state: { saved: true } };

/** Asks before the page is left while `dirty` is true. LeaveGuard does the asking. */
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const key = Symbol();
    open.add(key);
    return () => { open.delete(key); };
  }, [dirty]);
}
