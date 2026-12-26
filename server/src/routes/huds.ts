import { Router } from 'express';
import db from '../database/schema';
import { changedError, changedSince } from '../database/changed';
import { dropUploads } from '../database/uploads';
import { outdatedHuds, updateHuds } from '../hudUpdates';
import { liveWith } from '../onAir';
import { readHidden, scenes } from '../production';
import { hudsDir, hudSettings, invalidField, resolveConfig, syncHudTemplates, type Manifest } from '../database/hudTemplates';

const router = Router();
type Row = {id:number;name:string;settings:string;component:string;available:number;manifest:string|null;config:string|null;hidden:string};
const select = `SELECT h.id,h.slug,h.name,h.component,h.blocks_json,${hudSettings} settings,o.ct_color,o.t_color,
  coalesce(t.available,1) available,t.manifest,t.config,coalesce(o.hidden,'[]') hidden
  FROM huds h LEFT JOIN hud_templates t ON t.hud_id=h.id LEFT JOIN hud_options o ON o.hud_id=h.id`;
const builtIn:Manifest = {version:'',author:'',scenes:[],radar:null,killfeed:null,panel:[]};
function present({manifest,config,hidden,...row}:Row) {
  const details:Manifest = manifest ? JSON.parse(manifest) : builtIn;
  return {...row,template:!!manifest,...details,live:liveWith(row.id),hidden:JSON.parse(hidden) as string[],config:resolveConfig(details.panel,JSON.parse(config||'{}'))};
}
const isColor = (c:unknown) => c===null || (typeof c==='string' && /^#[0-9a-f]{6}$/i.test(c));
const find = (id:string|number) => db.prepare(select+' WHERE h.id=?').get(id) as Row|undefined;
/** The HUD that a change is for, or why it cannot be changed. */
function editable(id:string) {
  syncHudTemplates(db);
  const row = find(id);
  return {row,wrong:!row ? 'This HUD no longer exists.' : !row.available ? `The folder huds/${row.component} is missing, so nothing can be saved for ${row.name}.` : undefined};
}
/** Whether somebody else changed one of the values since a form loaded them. A missing value counts as null. */
const changedValues = (now:Record<string,unknown>,was:unknown) => !!was && typeof was==='object'
  && changedSince(Object.fromEntries(Object.keys(was).map(k=>[k,now[k]])),was);

// Pivotal One comes first. A template without its folder stays in the list while an event uses it.
router.get('/', (_req,res) => {
  syncHudTemplates(db);
  const rows = db.prepare(select+` WHERE coalesce(t.available,1)=1 OR h.id IN (SELECT hud_id FROM tournaments)
    ORDER BY t.hud_id IS NOT NULL,h.name COLLATE NOCASE`).all() as Row[];
  res.json(rows.map(present));
});
/** Tells developers why a folder or a scene does not show up. */
router.get('/problems', (_req,res) => {
  const problems = syncHudTemplates(db);
  for (const row of db.prepare(select+' WHERE t.available=1').all() as Row[]) {
    const unknown = present(row).scenes.filter(s=>!(scenes as readonly string[]).includes(s));
    if (unknown.length) problems.push({folder:row.component,error:'hud.json names unknown scenes: '+unknown.join(', ')});
  }
  res.json({folder:hudsDir,problems,outdated:outdatedHuds()});
});
/** Brings the template to copy and its guide up to date. Own HUDs are never touched. */
router.post('/update', (req,res) => {
  const list = outdatedHuds(), changed = list.filter(o=>o.changed).map(o=>'huds/'+o.name);
  const matches = list.map(o=>db.prepare('SELECT id FROM huds WHERE component=?').pluck().get(o.name) as number|undefined).map(id=>id&&liveWith(id)).filter(Boolean);
  const text = [changed.length && `You have changed ${changed.join(' and ')}. The update replaces that. Your version is kept in the folder backups.`,
    matches.length && `The template is on in a live match: ${matches.join(', ')}. The HUD changes there.`].filter(Boolean).join(' ');
  if (text && req.body?.live!==true) return res.status(409).json({error:text,live:true});
  try { updateHuds(); }
  catch (e) { console.error('Updating the HUD template',e); return res.status(500).json({error:'The template could not be updated. Close programs that have its files open, then try again.'}); }
  syncHudTemplates(db);
  return res.json({updated:list.map(o=>o.name)});
});
router.get('/:id', (req,res) => {
  syncHudTemplates(db);
  const row = find(req.params.id);
  return row ? res.json(present(row)) : res.sendStatus(404);
});
router.put('/:id/config', (req,res) => {
  const {row,wrong:missing} = editable(req.params.id);
  if (!row?.manifest || missing) return res.status(404).json({error:missing || 'This HUD has no settings.'});
  const {panel} = JSON.parse(row.manifest) as Manifest;
  const wrong = invalidField(panel,req.body);
  if (wrong) return res.status(400).json({error:'Check the value of '+wrong+'.'});
  const now = present(row).config, was = req.body.$was as typeof now|undefined;
  // No group of a panel can have this name.
  if (was && typeof was==='object' && Object.entries(was).some(([group,values])=>changedValues(now[group] ?? {},values))) return res.status(409).json(changedError);
  db.prepare('UPDATE hud_templates SET config=? WHERE hud_id=?').run(JSON.stringify(resolveConfig(panel,req.body)),row.id);
  dropUploads(db,Object.values(JSON.parse(row.config||'{}') as Record<string,object>).flatMap(group=>Object.values(group)));
  return res.json(present(find(row.id)!));
});
/** The colors of CT and T, in every event with this HUD. Null goes back to the color of its hud.json. */
router.put('/:id/colors', (req,res) => {
  const {row,wrong} = editable(req.params.id), {ct_color,t_color} = req.body ?? {};
  if (!row || wrong) return res.status(404).json({error:wrong});
  if (![ct_color,t_color].every(isColor)) return res.status(400).json({error:'Choose a color for CT and T.'});
  if (changedValues(JSON.parse(row.settings),req.body.was)) return res.status(409).json(changedError);
  db.prepare(`INSERT INTO hud_options(hud_id,ct_color,t_color) VALUES (?,?,?)
    ON CONFLICT(hud_id) DO UPDATE SET ct_color=excluded.ct_color,t_color=excluded.t_color`).run(row.id,ct_color,t_color);
  return res.json(present(find(row.id)!));
});
/** One color for all team logos and one for all sponsor logos. Null keeps the logos as they are. */
router.put('/:id/logos', (req,res) => {
  const {row,wrong} = editable(req.params.id), {team_logo_color,sponsor_logo_color} = req.body ?? {};
  if (!row || wrong) return res.status(404).json({error:wrong});
  if (![team_logo_color,sponsor_logo_color].every(isColor)) return res.status(400).json({error:'Choose a color for the logos.'});
  if (changedValues(JSON.parse(row.settings),req.body.was)) return res.status(409).json(changedError);
  db.prepare(`INSERT INTO hud_options(hud_id,team_logo_color,sponsor_logo_color) VALUES (?,?,?)
    ON CONFLICT(hud_id) DO UPDATE SET team_logo_color=excluded.team_logo_color,sponsor_logo_color=excluded.sponsor_logo_color`).run(row.id,team_logo_color,sponsor_logo_color);
  return res.json(present(find(row.id)!));
});
/** Layers this HUD never shows, in every event that uses it. The Director hides more for a single match. */
router.put('/:id/hidden', (req,res) => {
  const {row,wrong} = editable(req.params.id), {element,hide} = req.body ?? {};
  if (!row || wrong) return res.status(404).json({error:wrong});
  // One element at a time, so two people do not undo each other. `hidden` replaces the whole list.
  const others = (JSON.parse(row.hidden) as string[]).filter(k=>k!==element);
  const hidden = readHidden(element===undefined ? req.body?.hidden : typeof hide==='boolean' ? hide ? [...others,element] : others : null);
  if (!hidden) return res.status(400).json({error:'Choose elements of the HUD.'});
  // Scripts send no `live` and are not asked.
  const match = req.body.live===false && hidden.some(k=>!(JSON.parse(row.hidden) as string[]).includes(k)) && liveWith(row.id);
  if (match) return res.status(409).json({error:`This HUD is on in a live match: ${match}. The element disappears there at once.`,live:true});
  db.prepare('INSERT INTO hud_options(hud_id,hidden) VALUES (?,?) ON CONFLICT(hud_id) DO UPDATE SET hidden=excluded.hidden').run(row.id,JSON.stringify(hidden));
  return res.json(present(find(row.id)!));
});
export default router;
