import { Router, Request, Response } from 'express';
import db from '../database/schema';
import { changedError, changedSince, deleteError, goneError } from '../database/changed';
import { dropUploads, imageError, imagesFit } from '../database/uploads';

const router = Router();
const number = (value: unknown) => value === undefined || value === null || value === '' ? null : Number(value);

/** Points that fit on one map. */
const MOST = 200;
/** Named points on the radar picture as JSON, null for none of its own, or undefined if they are not valid. */
function readZones(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (!Array.isArray(value) || value.length > MOST) return undefined;
  const inside = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1024;
  if (!value.every(z => z && typeof z.name === 'string' && z.name.trim() && z.name.length <= 24 && inside(z.x) && inside(z.y))) return undefined;
  return JSON.stringify(value.map(z => ({ name: z.name.trim(), x: z.x, y: z.y, ...(z.lower === true && { lower: true }) })));
}
const zonesError = (value: unknown) => Array.isArray(value) && value.length > MOST ? `A map can have up to ${MOST} zone points. This one has ${value.length}.`
  : 'Every zone needs a name of up to 24 characters and a place on the radar.';

/** Why a map cannot be saved like this. CS2 sends the code, so a wrong one never fits. */
function invalid({ name, display_name, scale }: Record<string, unknown>) {
  if (typeof display_name !== 'string' || !display_name.trim()) return 'Enter a name.';
  if (typeof name !== 'string' || !/^\S+$/.test(name.trim())) return 'Enter the map code of CS2, without spaces.';
  if (number(scale) !== null && !(number(scale)! > 0)) return 'Use more than 0 units per pixel.';
}

const pictures = (id: unknown) => (db.prepare('SELECT icon_url, radar_url, radar_lower_url FROM cs2_maps WHERE id = ?').raw().get(id) ?? []) as unknown[];

// Get all CS2 maps (optionally filter by active pool)
router.get('/', (req: Request, res: Response) => {
  try {
    const activeOnly = req.query.active_pool === 'true';
    const query = activeOnly
      ? 'SELECT * FROM cs2_maps WHERE in_active_pool = 1 ORDER BY display_name'
      : 'SELECT *, (SELECT COUNT(DISTINCT match_id) FROM match_maps WHERE map_id = cs2_maps.id) AS matches FROM cs2_maps ORDER BY display_name';
    const maps = db.prepare(query).all();
    res.json(maps);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch maps' });
  }
});

// Get active map pool count
router.get('/pool/count', (req: Request, res: Response) => {
  try {
    const result = db.prepare('SELECT COUNT(*) as count FROM cs2_maps WHERE in_active_pool = 1').get() as any;
    res.json({ count: result.count });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get pool count' });
  }
});

// Get single map
router.get('/:id', (req: Request, res: Response) => {
  try {
    const map = db.prepare('SELECT * FROM cs2_maps WHERE id = ?').get(req.params.id);
    if (!map) {
      return res.status(404).json({ error: 'Map not found' });
    }
    res.json(map);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch map' });
  }
});

// Create map
router.post('/', (req: Request, res: Response) => {
  try {
    const { name, display_name, icon_url, radar_url, radar_lower_url, pos_x, pos_y, scale, threshold, in_active_pool } = req.body;

    const wrong = invalid(req.body);
    if (wrong) return res.status(400).json({ error: wrong });

    // Convert empty strings to null for optional fields
    const iconUrl = icon_url && icon_url.trim() !== '' ? icon_url : null;
    const radarUrl = radar_url && radar_url.trim() !== '' ? radar_url : null;
    const radarLowerUrl = radar_lower_url && radar_lower_url.trim() !== '' ? radar_lower_url : null;
    const posX = number(pos_x), posY = number(pos_y), mapScale = number(scale);
    const activePool = in_active_pool !== undefined ? (in_active_pool ? 1 : 0) : 1;
    const zones = readZones(req.body.zones);
    if (zones === undefined) return res.status(400).json({ error: zonesError(req.body.zones) });

    if (!imagesFit(iconUrl, radarUrl, radarLowerUrl)) return res.status(400).json({ error: imageError });

    const result = db.prepare(`
      INSERT INTO cs2_maps (name, display_name, icon_url, radar_url, radar_lower_url, pos_x, pos_y, scale, threshold, in_active_pool, zones)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(name.trim(), display_name.trim(), iconUrl, radarUrl, radarLowerUrl, posX, posY, mapScale, number(threshold), activePool, zones);

    const map = db.prepare('SELECT * FROM cs2_maps WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(map);
  } catch (error: any) {
    console.error('Error creating map:', error);
    if (error.message?.includes('UNIQUE constraint failed')) {
      return res.status(400).json({ error: 'Map name already exists' });
    }
    res.status(500).json({ error: error.message || 'Failed to create map' });
  }
});

// Update map
router.put('/:id', (req: Request, res: Response) => {
  try {
    const { name, display_name, icon_url, radar_url, radar_lower_url, pos_x, pos_y, scale, threshold, in_active_pool } = req.body;
    const wrong = invalid(req.body);
    if (wrong) return res.status(400).json({ error: wrong });

    // Convert empty strings to null for optional fields
    const iconUrl = icon_url && icon_url.trim() !== '' ? icon_url : null;
    const radarUrl = radar_url && radar_url.trim() !== '' ? radar_url : null;
    const radarLowerUrl = radar_lower_url && radar_lower_url.trim() !== '' ? radar_lower_url : null;
    const posX = number(pos_x), posY = number(pos_y), mapScale = number(scale);
    const activePool = in_active_pool !== undefined ? (in_active_pool ? 1 : 0) : 1;
    const zones = readZones(req.body.zones);
    if (zones === undefined) return res.status(400).json({ error: zonesError(req.body.zones) });

    if (!imagesFit(iconUrl, radarUrl, radarLowerUrl)) return res.status(400).json({ error: imageError });
    const row = db.prepare('SELECT * FROM cs2_maps WHERE id = ?').get(req.params.id) as { name: string } | undefined;
    if (!row) return res.status(404).json(goneError('map'));
    if (changedSince(row, req.body.was)) return res.status(409).json(changedError);
    // The score follows the code that CS2 sends, so it would stop.
    if (name.trim() !== row.name && db.prepare("SELECT 1 FROM match_maps WHERE map_id = ? AND status = 'live'").get(req.params.id))
      return res.status(409).json({ error: 'CS2 is playing this map now, so its code cannot change. Save the code after the map.' });
    const before = pictures(req.params.id);

    db.prepare(`
      UPDATE cs2_maps
      SET name = ?, display_name = ?, icon_url = ?, radar_url = ?, radar_lower_url = ?,
          pos_x = ?, pos_y = ?, scale = ?, threshold = CASE WHEN ? THEN ? ELSE threshold END, in_active_pool = ?,
          zones = CASE WHEN ? THEN ? ELSE zones END, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(name.trim(), display_name.trim(), iconUrl, radarUrl, radarLowerUrl, posX, posY, mapScale, Number('threshold' in req.body), number(threshold), activePool, Number('zones' in req.body), zones, req.params.id);
    dropUploads(db, before);

    const map = db.prepare('SELECT * FROM cs2_maps WHERE id = ?').get(req.params.id);
    res.json(map);
  } catch (error: any) {
    console.error('Error updating map:', error);
    if (error.message?.includes('UNIQUE constraint failed')) {
      return res.status(400).json({ error: 'Map name already exists' });
    }
    res.status(500).json({ error: error.message || 'Failed to update map' });
  }
});

// Delete map
router.delete('/:id', (req: Request, res: Response) => {
  try {
    // Without the map the HUD of these matches has no radar, and their veto and results lose its name.
    const matches = db.prepare('SELECT COUNT(DISTINCT match_id) FROM match_maps WHERE map_id = ?').pluck().get(req.params.id) as number;
    if (matches) return res.status(409).json({ error: `${matches === 1 ? 'A match uses' : matches + ' matches use'} this map. Edit the map and take it out of the active pool instead.` });
    const before = pictures(req.params.id);
    const row = db.prepare('SELECT * FROM cs2_maps WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json(goneError('map'));
    if (changedSince(row, req.body?.was)) return res.status(409).json(deleteError);
    db.prepare('DELETE FROM cs2_maps WHERE id = ?').run(req.params.id);
    dropUploads(db, before);
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete map' });
  }
});

export default router;
