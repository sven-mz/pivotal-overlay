import { Router } from 'express';
import db from '../database/schema';
import { playback } from '../recorder';
import { changedError, changedSince, deleteError, goneError } from '../database/changed';

const router = Router();
const sources = {
  tournaments: `SELECT t.id,t.name,t.hud_id,t.ruleset_id,
    h.name hud_name,r.name ruleset_name,
    (SELECT group_concat(name,', ') FROM (SELECT s.name FROM assignments a JOIN sponsors s ON s.id=a.sponsor_id WHERE a.tournament_id=t.id ORDER BY s.id)) sponsors,
    (SELECT count(*) FROM matches WHERE tournament_id=t.id) matches,
    (SELECT group_concat(name,', ') FROM (SELECT a.name||' vs '||b.name name FROM matches m JOIN teams a ON a.id=m.team1_id JOIN teams b ON b.id=m.team2_id
      WHERE m.tournament_id=t.id ORDER BY m.match_date DESC LIMIT 3)) match_names
    FROM tournaments t LEFT JOIN huds h ON h.id=t.hud_id LEFT JOIN rulesets r ON r.id=t.ruleset_id`,
  rulesets: "SELECT *,(SELECT group_concat(name,', ') FROM tournaments WHERE ruleset_id=rulesets.id) events FROM rulesets"
};
type Rules = {max_regulation_rounds:number;overtime_rounds_per_side:number};
type Row = Rules & {id:number;name:string;hud_id:number;ruleset_id:number};
const rulesOf = (id:unknown) => db.prepare('SELECT max_regulation_rounds,overtime_rounds_per_side FROM rulesets WHERE id=?').get(id) as Rules|undefined;
const differ = (a:Rules,b:Rules) => a.max_regulation_rounds!==b.max_regulation_rounds||a.overtime_rounds_per_side!==b.overtime_rounds_per_side;
/** What saving means for live matches of these events, or undefined without any. */
function liveChange(events:number[],rules:boolean,hud?:string) {
  if (!rules && !hud) return;
  const live = db.prepare(`SELECT a.name||' vs '||b.name FROM matches m JOIN teams a ON a.id=m.team1_id JOIN teams b ON b.id=m.team2_id
    WHERE m.status='live' AND m.id<>? AND (? OR m.rules_rounds IS NULL) AND m.tournament_id IN (SELECT value FROM json_each(?))`)
    .pluck().all(playback.id,hud?1:0,JSON.stringify(events)) as string[];
  if (!live.length) return;
  const one = live.length===1;
  return `${live.join(', ')} ${one?'is':'are'} live.`
    +(hud?` ${one?'Its':'Their'} HUD in OBS changes to ${hud}.`:'')
    +(rules?` The new rounds count for ${one?'it':'them'} too, so the present map may end at another score.`:'');
}
/** Completed matches keep the rules they were played with. */
const keepRules = (events:number[],rules:Rules) => db.prepare(`UPDATE matches SET rules_rounds=?,rules_overtime=?
  WHERE status='completed' AND rules_rounds IS NULL AND tournament_id IN (SELECT value FROM json_each(?))`)
  .run(rules.max_regulation_rounds,rules.overtime_rounds_per_side,JSON.stringify(events));

for (const [table,query] of Object.entries(sources)) {
  const url = '/' + table, kind = table==='rulesets'?'ruleset':'event';
  const select = 'SELECT * FROM ('+query+')';
  router.get(url, (_req,res) => res.json(db.prepare(select+' ORDER BY name COLLATE NOCASE').all()));
  router.get(url+'/:id', (req,res) => {
    const row = db.prepare(select+' WHERE id=?').get(req.params.id);
    return row ? res.json(row) : res.sendStatus(404);
  });
  router.delete(url+'/:id', (req,res) => {
    try {
      const row = db.prepare(select+' WHERE id=?').get(req.params.id) as {matches?:number;match_names?:string;events?:string}|undefined;
      if (!row) return res.status(404).json(goneError(kind));
      if (row.matches) return res.status(409).json({error:`Matches of this event: ${row.match_names}${row.matches>3?` and ${row.matches-3} more`:''}. Give them another event first.`});
      if (row.events) return res.status(409).json({error:`Events with this ruleset: ${row.events}. Give them another ruleset first.`});
      if (changedSince(row,req.body?.was)) return res.status(409).json(deleteError);
      db.prepare('DELETE FROM '+table+' WHERE id=?').run(req.params.id);
      return res.sendStatus(204);
    } catch(error) { console.error(error); return res.status(500).json({error:'Could not delete this '+kind+'.'}); }
  });
  for (const method of ['post','put'] as const) {
    router[method](url+(method==='put'?'/:id':''), (req,res) => {
      const body = req.body || {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) return res.status(400).json({error:'Enter a name.'});
      const row = method==='put' ? db.prepare(select+' WHERE id=?').get(req.params.id) as Row|undefined : undefined;
      if (method==='put') {
        if (!row) return res.status(404).json(goneError(kind));
        if (changedSince(row,body.was)) return res.status(409).json(changedError);
      }
      // Two old ones may share a name until somebody corrects it.
      if (name!==row?.name && db.prepare('SELECT 1 FROM '+table+' WHERE name=? COLLATE NOCASE AND id IS NOT ?').get(name,row?.id??null))
        return res.status(409).json({error:`There is already ${kind==='event'?'an':'a'} ${kind} named ${name}. Choose another name.`});
      let question: string|undefined, keep: (()=>unknown)|undefined;
      const values: Record<string,string|number|null> = {name};
      if (table === 'rulesets') {
        const rounds = Number(body.max_regulation_rounds), ot = Number(body.overtime_rounds_per_side);
        if (!Number.isInteger(rounds) || rounds<2 || rounds>100 || rounds%2 || !Number.isInteger(ot) || ot<1 || ot>30)
          return res.status(400).json({error:'Use an even number from 2 to 100 for the regulation rounds and 1 to 30 overtime rounds per side.'});
        Object.assign(values,{max_regulation_rounds:rounds,overtime_rounds_per_side:ot,rounds_to_win:rounds/2+1});
        if (row && differ(row,values as unknown as Rules)) {
          const events = db.prepare('SELECT id FROM tournaments WHERE ruleset_id=?').pluck().all(row.id) as number[];
          question = liveChange(events,true);
          keep = () => keepRules(events,row);
        }
      }
      if (table === 'tournaments') {
        for (const key of ['hud_id','ruleset_id']) {
          values[key] = Number(body[key]) || null;
        }
        // Pivotal One unless the event names another HUD.
        const hud = db.prepare(values.hud_id ? 'SELECT id,name FROM huds WHERE id=?' : "SELECT id,name FROM huds WHERE slug='pivotal-one' AND ? IS NULL")
          .get(values.hud_id) as {id:number;name:string}|undefined;
        if (!hud) return res.status(400).json({error:'This HUD no longer exists. Choose another one.'});
        values.hud_id = hud.id;
        if (!values.ruleset_id) return res.status(400).json({error:'Choose a ruleset.'});
        const rules = rulesOf(values.ruleset_id);
        if (!rules) return res.status(400).json({error:'This ruleset no longer exists. Choose another one.'});
        if (row) {
          const old = rulesOf(row.ruleset_id), other = !!old && differ(old,rules);
          question = liveChange([row.id],other,hud.id!==row.hud_id?hud.name:undefined);
          if (other) keep = () => keepRules([row.id],old!);
        }
      }
      if (question && body.live!==true) return res.status(409).json({error:question,live:true});
      try {
        const id = db.transaction(() => {
          keep?.();
          const keys = Object.keys(values);
          const sql = method==='post' ? 'INSERT INTO '+table+' ('+keys.join()+') VALUES ('+keys.map(k=>'@'+k).join()+')'
            : 'UPDATE '+table+' SET '+keys.map(k=>k+'=@'+k).join()+' WHERE id=@id';
          const result = db.prepare(sql).run({...values,id:req.params.id || null});
          if (!result.changes) throw Error();
          const id = req.params.id || result.lastInsertRowid;
          return id;
        })();
        return res.status(method==='post'?201:200).json(db.prepare(select+' WHERE id=?').get(id));
      } catch(error) { console.error(error); return res.status(500).json({error:'Could not save this '+kind+'.'}); }
    });
  }
}
export default router;
