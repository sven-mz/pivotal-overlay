import { Router, Request, Response } from 'express';
import db from '../database/schema';
import { changedError } from '../database/changed';
import { swapTeams } from '../production';

type Step = Record<'veto_number'|'veto_type'|'veto_team'|'map_id'|'team1_started_as', string|number|null>;
/** The steps as text, so what a form loaded can be compared with what is saved now. */
const steps = (rows: Step[]) => JSON.stringify(rows.map(r => [r.veto_number, r.veto_type, r.veto_team, r.map_id, r.team1_started_as].map(v => v ?? null)));

const router = Router({ mergeParams: true }); // mergeParams to access :matchId from parent router

// Get all maps for a match (ordered by veto_number)
router.get('/', (req: Request, res: Response) => {
  try {
    const matchId = req.params.matchId;

    const maps = db.prepare(`
      SELECT
        mm.*,
        m.name as map_name,
        m.display_name as map_display_name,
        m.icon_url as map_icon_url,
        m.radar_url as map_radar_url,
        m.radar_lower_url as map_radar_lower_url,
        m.pos_x as map_pos_x,
        m.pos_y as map_pos_y,
        m.scale as map_scale,
        m.threshold as map_threshold,
        m.zones as map_zones
      FROM match_maps mm
      LEFT JOIN cs2_maps m ON mm.map_id = m.id
      WHERE mm.match_id = ?
      ORDER BY mm.veto_number, mm.map_number
    `).all(matchId);

    res.json(maps);
  } catch (error: any) {
    console.error('Error fetching match maps:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch match maps' });
  }
});

// Bulk update veto table for a match (MUST be before /:mapNumber to avoid param capture)
router.put('/veto', (req: Request, res: Response) => {
  try {
    const matchId = req.params.matchId;
    const { vetoes } = req.body;

    if (!Array.isArray(vetoes)) {
      return res.status(400).json({ error: 'vetoes must be an array' });
    }

    const saved = db.prepare('SELECT * FROM match_maps WHERE match_id=? AND veto_number IS NOT NULL ORDER BY veto_number').all(matchId) as Step[];
    if (Array.isArray(req.body.was) && steps(req.body.was) !== steps(saved)) return res.status(409).json(changedError);

    // The form sends the full veto on every save. Keep played rows and their scores.
    const played = db.prepare("SELECT * FROM match_maps WHERE match_id=? AND status IN ('live','completed')")
      .all(matchId) as Array<{id:number, status:string, veto_number:number, map_id:number, veto_type:string, team1_started_as:string|null}>;
    for (const row of played) {
      const proposed = vetoes.find(v => v.veto_number === row.veto_number);
      if (!proposed || proposed.map_id !== row.map_id || proposed.veto_type !== row.veto_type ||
          // A wrong starting side shows only once the map is live.
          (row.status !== 'live' && (proposed.team1_started_as || null) !== row.team1_started_as)) {
        return res.status(409).json({error: 'Match details saved. Veto unchanged because a live or completed map was edited.'});
      }
    }
    const ids = vetoes.map(v => v.map_id).filter(Boolean).map(Number);
    if (new Set(ids).size !== ids.length) return res.status(400).json({ error: 'Match details saved. Veto unchanged because a map is in it twice.' });
    // Steps keep their id, so a result that is being typed for one of them still finds it.
    const deleteOthers = db.prepare(`DELETE FROM match_maps WHERE match_id = ? AND status = 'upcoming'
      AND (veto_number IS NULL OR veto_number NOT IN (SELECT value FROM json_each(?)))`);
    const updateVeto = db.prepare(`UPDATE match_maps SET map_id = ?, veto_type = ?, veto_team = ?, team1_started_as = ?, map_number = ?, updated_at = CURRENT_TIMESTAMP
      WHERE match_id = ? AND veto_number = ? AND status = 'upcoming'`);
    const insertVeto = db.prepare(`
      INSERT INTO match_maps (match_id, veto_number, map_id, veto_type, veto_team, team1_started_as, map_number, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'upcoming')
    `);

    const transaction = db.transaction(() => {
      for (const row of played) {
        const side = vetoes.find(v => v.veto_number === row.veto_number).team1_started_as || null;
        if (side === row.team1_started_as) continue;
        db.prepare('UPDATE match_maps SET team1_started_as=? WHERE id=?').run(side, row.id);
        // Without a side team 1 counts as CT.
        if ((side || 'CT') !== (row.team1_started_as || 'CT')) swapTeams(String(matchId), row.id);
      }
      // Only the upcoming rows change
      deleteOthers.run(matchId, JSON.stringify(vetoes.map(v => v.veto_number)));

      // Auto-compute map_number for picked/decider maps (play order)
      let playOrder = 1;

      for (const veto of vetoes) {
        const mapNumber = (veto.veto_type === 'pick' || veto.veto_type === 'decider')
          ? playOrder++
          : null;

        if (played.some(row => row.veto_number === veto.veto_number)) continue;
        const values = [veto.map_id || null, veto.veto_type || null, veto.veto_team ?? null, veto.team1_started_as || null, mapNumber];
        if (!updateVeto.run(...values, matchId, veto.veto_number).changes) insertVeto.run(matchId, veto.veto_number, ...values);
      }
    });

    transaction();

    // Return updated maps
    const maps = db.prepare(`
      SELECT
        mm.*,
        m.name as map_name,
        m.display_name as map_display_name,
        m.icon_url as map_icon_url,
        m.radar_url as map_radar_url
      FROM match_maps mm
      LEFT JOIN cs2_maps m ON mm.map_id = m.id
      WHERE mm.match_id = ?
      ORDER BY mm.veto_number
    `).all(matchId);

    res.json(maps);
  } catch (error: any) {
    console.error('Error updating veto:', error);
    res.status(500).json({ error: error.message || 'Failed to update veto' });
  }
});

export default router;
