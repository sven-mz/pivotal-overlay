import { Router, Request, Response } from 'express';
import db from '../database/schema';
import { changedError, changedSince, deleteError, goneError } from '../database/changed';
import { answerBulk, BadRow, diff, type Plan } from '../database/bulk';
import { dropUploads, imageError, imagesFit } from '../database/uploads';

const router = Router();

const logo = (id: unknown) => db.prepare('SELECT logo_url FROM teams WHERE id = ?').pluck().get(id);

const clean = (v: unknown) => typeof v === 'string' ? v.trim() : '';
/** Why a team cannot be saved like this. Two old ones may share a name until somebody corrects it. */
function invalid(body: { name?: unknown; short_name?: unknown }, row?: { id: number; name: string }) {
  const name = clean(body.name);
  if (!name || !clean(body.short_name)) return 'Name and short name are required';
  if (name !== row?.name && db.prepare('SELECT 1 FROM teams WHERE name = ? COLLATE NOCASE AND id > 0 AND id IS NOT ?').get(name, row?.id ?? null))
    return `There is already a team named ${name}. Choose another name.`;
}

// Get all teams. Those of a rehearsal have negative ids.
router.get('/', (req: Request, res: Response) => {
  try {
    const teams = db.prepare(`SELECT *, (SELECT COUNT(*) FROM matches WHERE team1_id = teams.id OR team2_id = teams.id) matches
      FROM teams WHERE id>0 ORDER BY name COLLATE NOCASE`).all();
    res.json(teams);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch teams' });
  }
});

// Get single team
router.get('/:id', (req: Request, res: Response) => {
  try {
    const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(req.params.id);
    if (!team) {
      return res.status(404).json({ error: 'Team not found' });
    }
    res.json(team);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch team' });
  }
});

// Create team
router.post('/', (req: Request, res: Response) => {
  try {
    const { name, short_name, logo_url } = req.body;

    const wrong = invalid(req.body);
    if (wrong) return res.status(400).json({ error: wrong });

    if (!imagesFit(logo_url)) return res.status(400).json({ error: imageError });

    const result = db.prepare(`
      INSERT INTO teams (name, short_name, logo_url)
      VALUES (?, ?, ?)
    `).run(clean(name), clean(short_name), logo_url || null);

    const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(team);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create team' });
  }
});

/** Creates or updates many teams at once. Teams are found by name. */
function saveAll(rows: {name:string;short_name:string}[]): Plan {
  const plan: Plan = { created: 0, updated: 0, changes: [] }, seen = new Set<string>();
  for (const r of rows) {
    const name = r.name.trim(), short = r.short_name.trim();
    if (seen.has(name.toLowerCase())) throw new BadRow(name + ' is in the list twice. Nothing was saved.');
    seen.add(name.toLowerCase());
    const found = db.prepare('SELECT id,name,short_name FROM teams WHERE name=? COLLATE NOCASE AND id>0').get(name) as {id:number;name:string;short_name:string}|undefined;
    if (found) {
      db.prepare('UPDATE teams SET short_name=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(short, found.id);
      plan.updated++;
      const text = diff([['short name', found.short_name, short]]);
      if (text) plan.changes.push(found.name + ': ' + text);
    } else {
      db.prepare('INSERT INTO teams (name,short_name) VALUES (?,?)').run(name, short);
      plan.created++;
    }
  }
  return plan;
}
router.post('/bulk', (req: Request, res: Response) => {
  const rows = req.body?.teams;
  if (!Array.isArray(rows) || !rows.length || rows.length > 300) return res.status(400).json({ error: 'Send 1 to 300 teams.' });
  const ok = (v: unknown) => typeof v === 'string' && !!v.trim() && v.length <= 64;
  const bad = rows.findIndex(r => !ok(r?.name) || !ok(r.short_name));
  if (bad >= 0) return res.status(400).json({ error: 'Check name and short name of team ' + (bad + 1) + '. Nothing was saved.' });
  return answerBulk(req, res, () => saveAll(rows), 'team');
});

// Update team
router.put('/:id', (req: Request, res: Response) => {
  try {
    const { name, short_name, logo_url } = req.body;

    if (!imagesFit(logo_url)) return res.status(400).json({ error: imageError });
    const row = db.prepare('SELECT * FROM teams WHERE id = ?').get(req.params.id) as { id: number; name: string } | undefined;
    if (!row) return res.status(404).json(goneError('team'));
    if (changedSince(row, req.body.was)) return res.status(409).json(changedError);
    const wrong = invalid(req.body, row);
    if (wrong) return res.status(400).json({ error: wrong });
    const before = logo(req.params.id);

    db.prepare(`
      UPDATE teams
      SET name = ?, short_name = ?, logo_url = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(clean(name), clean(short_name), logo_url || null, req.params.id);
    dropUploads(db, [before]);

    const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(req.params.id);
    res.json(team);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update team' });
  }
});

// Delete team
router.delete('/:id', (req: Request, res: Response) => {
  try {
    const matches = db.prepare('SELECT COUNT(*) FROM matches WHERE team1_id = @id OR team2_id = @id').pluck().get({ id: req.params.id }) as number;
    if (matches) return res.status(409).json({ error: `This team plays in ${matches === 1 ? 'a match. Delete that match' : matches + ' matches. Delete those matches'} first.` });
    const row = db.prepare('SELECT * FROM teams WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json(goneError('team'));
    if (changedSince(row, req.body?.was)) return res.status(409).json(deleteError);
    const before = logo(req.params.id);
    db.prepare('DELETE FROM teams WHERE id = ?').run(req.params.id);
    dropUploads(db, [before]);
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete team' });
  }
});

export default router;
