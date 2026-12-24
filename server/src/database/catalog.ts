import type Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { createHudTemplates } from './hudTemplates';

export function initializeCatalog(db: Database.Database) {
  db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS huds (
        id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        component TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}', blocks_json TEXT
      );
      CREATE TABLE IF NOT EXISTS rulesets (
        id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL,
        max_regulation_rounds INTEGER NOT NULL, overtime_rounds_per_side INTEGER NOT NULL,
        rounds_to_win INTEGER NOT NULL
      );
    `);
    if (!db.prepare("SELECT 1 FROM pragma_table_info('players') WHERE name='camera_url'").get())
      db.exec('ALTER TABLE players ADD COLUMN camera_url TEXT');
    db.exec('CREATE TABLE IF NOT EXISTS results (match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE, snapshot TEXT NOT NULL)');
    const manifest = path.resolve(__dirname, '../../../client/src/huds/pivotal-one/hud.json');
    const {name,settings}=JSON.parse(fs.readFileSync(manifest,'utf8'));
    const one=db.prepare(`INSERT INTO huds(slug,name,component,settings) VALUES ('pivotal-one',?,'pivotal-one',?)
      ON CONFLICT(slug) DO UPDATE SET name=excluded.name,component=excluded.component,settings=excluded.settings
      RETURNING id`).get(name,JSON.stringify(settings)) as {id:number};
    const columns=db.pragma('table_info(tournaments)') as {name:string}[];
    if(!columns.some(c=>c.name==='hud_id')){
      db.exec(`
        ALTER TABLE tournaments ADD COLUMN hud_id INTEGER REFERENCES huds(id);
        ALTER TABLE tournaments ADD COLUMN ruleset_id INTEGER REFERENCES rulesets(id);
        INSERT INTO rulesets VALUES (1,'MR12',24,3,13),(2,'MR15',30,3,16);
        INSERT INTO rulesets(name,max_regulation_rounds,overtime_rounds_per_side,rounds_to_win)
          SELECT name||' #'||id,coalesce(max_regulation_rounds,24),coalesce(overtime_rounds_per_side,3),coalesce(rounds_to_win,13) FROM tournaments;
        UPDATE tournaments SET ruleset_id=(SELECT id FROM rulesets WHERE rulesets.name=tournaments.name||' #'||tournaments.id);
      `);
    }
    // The rules a match was completed with, kept once its event gets others. Without them the rules of the event count.
    if(!db.prepare("SELECT 1 FROM pragma_table_info('matches') WHERE name='rules_rounds'").get())
      db.exec('ALTER TABLE matches ADD COLUMN rules_rounds INTEGER; ALTER TABLE matches ADD COLUMN rules_overtime INTEGER');
    db.exec(`CREATE TRIGGER IF NOT EXISTS match_rules AFTER UPDATE OF status,tournament_id ON matches
      WHEN new.rules_rounds IS NOT NULL AND (new.status='upcoming' OR new.tournament_id IS NOT old.tournament_id)
      BEGIN UPDATE matches SET rules_rounds=NULL,rules_overtime=NULL WHERE id=new.id; END`);
    // Events had map pools of their own. Now every veto uses the active maps.
    if(columns.some(c=>c.name==='pool_id'))db.exec('ALTER TABLE tournaments DROP COLUMN pool_id');
    db.exec('DROP TABLE IF EXISTS pool_maps; DROP TABLE IF EXISTS map_pools');
    // HUDs from before the template folders are archived. Templates keep their events.
    createHudTemplates(db);
    const current="SELECT id FROM huds WHERE slug='pivotal-one' UNION SELECT hud_id FROM hud_templates";
    db.exec(`
      CREATE TABLE IF NOT EXISTS archived_huds AS SELECT * FROM huds WHERE 0;
      INSERT INTO archived_huds SELECT * FROM huds WHERE id NOT IN (${current});
    `);
    db.prepare(`UPDATE tournaments SET hud_id=? WHERE hud_id IS NULL OR hud_id NOT IN (${current})`).run(one.id);
    db.exec(`DELETE FROM huds WHERE id NOT IN (${current})`);
  })();
}
