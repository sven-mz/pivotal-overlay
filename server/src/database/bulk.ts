import type { Request, Response } from 'express';
import db from './schema';

/** What an import does. `changes` has a line for every record that gets other values. */
export type Plan = { created: number; updated: number; changes: string[] };
/** A row that cannot be imported, with the reason for the operator. */
export class BadRow extends Error {}

/** The values that differ, for the operator. */
export const diff = (fields: [string, unknown, unknown][]) => fields.filter(([, old, now]) => (old ?? '') !== (now ?? ''))
  .map(([label, old, now]) => `${label} ${now || 'empty'} (was ${old || 'empty'})`).join(', ');

/** Saves all rows or none. With `check` nothing is saved and the plan comes back.
    `plan` is what the operator agreed to: when others changed something since, the new plan comes back instead. */
export function answerBulk(req: Request, res: Response, save: () => Plan, kind: string) {
  const { check, plan: seen } = req.body as { check?: boolean; plan?: Plan };
  const undo = new Error('undo');
  let plan: Plan | undefined;
  try {
    db.transaction(() => {
      plan = save();
      if (check || seen && JSON.stringify([seen.created, seen.changes]) !== JSON.stringify([plan.created, plan.changes])) throw undo;
    })();
    return res.json({ created: plan!.created, updated: plan!.updated });
  } catch (error) {
    if (error === undo) return check ? res.json(plan) : res.status(409).json({ error: `Somebody else changed these ${kind}s meanwhile. Check the list again.`, plan });
    if (error instanceof BadRow) return res.status(400).json({ error: error.message });
    console.error(error);
    return res.status(500).json({ error: `Could not save the ${kind}s. Nothing was saved.` });
  }
}
