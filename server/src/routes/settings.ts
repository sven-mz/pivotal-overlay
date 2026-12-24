import { Router, Request, Response } from 'express';
import db from '../database/schema';
import { changedError, changedSince } from '../database/changed';

const router = Router();

// Get all settings
router.get('/', (req: Request, res: Response) => {
  try {
    const settings = db.prepare('SELECT * FROM settings').all();
    const settingsObj = settings.reduce((acc: any, setting: any) => {
      acc[setting.key] = setting.value;
      return acc;
    }, {});
    res.json(settingsObj);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// Update setting
router.put('/:key', (req: Request, res: Response) => {
  try {
    const { value, was } = req.body;
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(req.params.key) ?? { value: null };
    if (was !== undefined && changedSince(row, { value: was })) return res.status(409).json(changedError);

    db.prepare(`
      INSERT INTO settings (key, value, updated_at)
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = CURRENT_TIMESTAMP
    `).run(req.params.key, value, value);

    res.json({ key: req.params.key, value });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update setting' });
  }
});

export default router;
