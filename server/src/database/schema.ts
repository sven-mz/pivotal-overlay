import fs from 'node:fs';
import {initRanking} from './ranking';
import { initializeCatalog } from './catalog';
import Database from 'better-sqlite3';
import path from 'path';

const file = process.env.OVERLAY_DB || path.join(__dirname, '../../data/overlay.db');
// The folder is not in git, so a fresh copy does not have it.
if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
const db = new Database(file);

// Enable foreign keys
db.pragma('foreign_keys = ON');

// Create tables
export function initializeDatabase() {
  // Teams table
  db.exec(`
    CREATE TABLE IF NOT EXISTS teams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      short_name TEXT NOT NULL,
      logo_url TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Players table
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      steam_id TEXT UNIQUE,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      nickname TEXT NOT NULL,
      picture_url TEXT,
      team_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
    )
  `);

  // Tournaments table
  db.exec(`
    CREATE TABLE IF NOT EXISTS tournaments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      ct_color TEXT DEFAULT '#3b82f6',
      t_color TEXT DEFAULT '#f97316',
      rounds_to_win INTEGER DEFAULT 13,
      overtime_rounds_per_side INTEGER DEFAULT 3,
      max_regulation_rounds INTEGER DEFAULT 24,
      show_player_pictures TEXT DEFAULT 'true',
      show_team_logos TEXT DEFAULT 'true',
      show_kill_feed TEXT DEFAULT 'true',
      show_player_stats TEXT DEFAULT 'true',
      show_player_money TEXT DEFAULT 'true',
      show_player_kd TEXT DEFAULT 'true',
      show_grenades TEXT DEFAULT 'true',
      show_bomb_timer TEXT DEFAULT 'true',
      show_equipment_icons TEXT DEFAULT 'true',
      score_bar_style TEXT DEFAULT 'expanded',
      primary_font TEXT DEFAULT 'Inter',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Migration: Add new columns to existing tournaments table
  const tournamentsColumns = db.prepare("PRAGMA table_info(tournaments)").all() as any[];
  const existingTournamentColumns = tournamentsColumns.map((col: any) => col.name);

  if (!existingTournamentColumns.includes('rounds_to_win')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN rounds_to_win INTEGER DEFAULT 13`);
  }
  if (!existingTournamentColumns.includes('overtime_rounds_per_side')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN overtime_rounds_per_side INTEGER DEFAULT 3`);
  }
  if (!existingTournamentColumns.includes('max_regulation_rounds')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN max_regulation_rounds INTEGER DEFAULT 24`);
  }
  if (!existingTournamentColumns.includes('show_player_pictures')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN show_player_pictures TEXT DEFAULT 'true'`);
  }
  if (!existingTournamentColumns.includes('show_team_logos')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN show_team_logos TEXT DEFAULT 'true'`);
  }
  if (!existingTournamentColumns.includes('primary_font')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN primary_font TEXT DEFAULT 'Inter'`);
  }
  if (!existingTournamentColumns.includes('team_layout')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN team_layout TEXT DEFAULT 'horizontal'`);
  }
  if (!existingTournamentColumns.includes('show_kill_feed')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN show_kill_feed TEXT DEFAULT 'true'`);
  }
  if (!existingTournamentColumns.includes('show_player_stats')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN show_player_stats TEXT DEFAULT 'true'`);
  }
  if (!existingTournamentColumns.includes('show_player_money')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN show_player_money TEXT DEFAULT 'true'`);
  }
  if (!existingTournamentColumns.includes('show_player_kd')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN show_player_kd TEXT DEFAULT 'true'`);
  }
  if (!existingTournamentColumns.includes('show_grenades')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN show_grenades TEXT DEFAULT 'true'`);
  }
  if (!existingTournamentColumns.includes('show_bomb_timer')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN show_bomb_timer TEXT DEFAULT 'true'`);
  }
  if (!existingTournamentColumns.includes('score_bar_style')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN score_bar_style TEXT DEFAULT 'expanded'`);
  }
  if (!existingTournamentColumns.includes('show_equipment_icons')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN show_equipment_icons TEXT DEFAULT 'true'`);
  }

  // Matches table
  db.exec(`
    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      team1_id INTEGER NOT NULL,
      team2_id INTEGER NOT NULL,
      tournament_id INTEGER,
      stage_name TEXT,
      decides_event INTEGER NOT NULL DEFAULT 0,
      format TEXT CHECK(format IN ('BO1', 'BO3', 'BO5')) DEFAULT 'BO3',
      match_date DATETIME DEFAULT CURRENT_TIMESTAMP,
      status TEXT CHECK(status IN ('upcoming', 'live', 'completed')) DEFAULT 'upcoming',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (team1_id) REFERENCES teams(id),
      FOREIGN KEY (team2_id) REFERENCES teams(id),
      FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE SET NULL
    )
  `);

  // Migration: stages were a table of their own, and the name alone made a match the final.
  // stage_name is not used any more. It keeps the names entered so far.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('matches') WHERE name='stage_name'").get()) db.transaction(() => db.exec(`
    ALTER TABLE matches ADD COLUMN stage_name TEXT;
    ALTER TABLE matches ADD COLUMN decides_event INTEGER NOT NULL DEFAULT 0;
    UPDATE matches SET stage_name=(SELECT trim(name) FROM tournament_stages WHERE id=matches.stage_id);
    UPDATE matches SET decides_event=1 WHERE lower(stage_name) IN ('final','finale','grand final','grand finals','großes finale');
  `))();

  // CS2 Maps table (reference data for all CS2 maps)
  db.exec(`
    CREATE TABLE IF NOT EXISTS cs2_maps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      icon_url TEXT,
      radar_url TEXT,
      radar_lower_url TEXT,
      pos_x REAL,
      pos_y REAL,
      scale REAL,
      threshold REAL,
      in_active_pool INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.exec(`CREATE TABLE IF NOT EXISTS gsi_tokens (
    match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
    token TEXT UNIQUE NOT NULL
  )`);

  // Match Maps table (tracks each map in a match series / veto)
  db.exec(`
    CREATE TABLE IF NOT EXISTS match_maps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      map_id INTEGER,
      map_number INTEGER,
      veto_number INTEGER,
      veto_type TEXT CHECK(veto_type IN ('pick', 'ban', 'decider')),
      veto_team INTEGER CHECK(veto_team IN (1, 2)),
      team1_started_as TEXT CHECK(team1_started_as IN ('CT', 'T')),
      status TEXT CHECK(status IN ('upcoming', 'live', 'completed')) DEFAULT 'upcoming',
      team1_score INTEGER DEFAULT 0,
      team2_score INTEGER DEFAULT 0,
      winner_team INTEGER CHECK(winner_team IN (1, 2)),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (map_id) REFERENCES cs2_maps(id) ON DELETE SET NULL,
      UNIQUE(match_id, veto_number)
    )
  `);

  // Migration: Add in_active_pool to cs2_maps
  const mapsColumns = db.prepare("PRAGMA table_info(cs2_maps)").all() as any[];
  const existingMapsColumns = mapsColumns.map((col: any) => col.name);

  if (!existingMapsColumns.includes('in_active_pool')) {
    db.exec(`ALTER TABLE cs2_maps ADD COLUMN in_active_pool INTEGER DEFAULT 1`);
  }
  if (!existingMapsColumns.includes('threshold')) {
    db.exec(`ALTER TABLE cs2_maps ADD COLUMN threshold REAL`);
    // Backfill threshold values for multi-level maps
    db.prepare(`UPDATE cs2_maps SET threshold = ? WHERE name = ?`).run(-480, 'de_nuke');
    db.prepare(`UPDATE cs2_maps SET threshold = ? WHERE name = ?`).run(11720, 'de_vertigo');
    db.prepare(`UPDATE cs2_maps SET threshold = ? WHERE name = ?`).run(-50, 'de_train');
  }

  // Migration: named points on the radar as JSON. Without any, the map uses the standard ones of the client.
  if (!existingMapsColumns.includes('zones')) db.exec('ALTER TABLE cs2_maps ADD COLUMN zones TEXT');

  // Migration: Add veto columns to match_maps
  const matchMapsColumns = db.prepare("PRAGMA table_info(match_maps)").all() as any[];
  const existingMatchMapsColumns = matchMapsColumns.map((col: any) => col.name);

  if (!existingMatchMapsColumns.includes('veto_number')) {
    db.exec(`ALTER TABLE match_maps ADD COLUMN veto_number INTEGER`);
  }
  if (!existingMatchMapsColumns.includes('veto_type')) {
    db.exec(`ALTER TABLE match_maps ADD COLUMN veto_type TEXT CHECK(veto_type IN ('pick', 'ban', 'decider'))`);
  }
  if (!existingMatchMapsColumns.includes('veto_team')) {
    db.exec(`ALTER TABLE match_maps ADD COLUMN veto_team INTEGER CHECK(veto_team IN (1, 2))`);
  }
  if (!existingMatchMapsColumns.includes('team1_started_as')) {
    db.exec(`ALTER TABLE match_maps ADD COLUMN team1_started_as TEXT CHECK(team1_started_as IN ('CT', 'T'))`);
  }

  // Templates table
  db.exec(`
    CREATE TABLE IF NOT EXISTS templates (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      blocks_json TEXT NOT NULL DEFAULT '{}',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Migration: add template_id to tournaments
  const tourColsCheck = db.prepare("PRAGMA table_info(tournaments)").all() as any[];
  if (!tourColsCheck.map((c: any) => c.name).includes('template_id')) {
    db.exec(`ALTER TABLE tournaments ADD COLUMN template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL`);
  }

  // Migration: add resolution to templates
  const tmplColsCheck = db.prepare("PRAGMA table_info(templates)").all() as any[];
  if (!tmplColsCheck.map((c: any) => c.name).includes('resolution')) {
    db.exec(`ALTER TABLE templates ADD COLUMN resolution TEXT NOT NULL DEFAULT '1920x1080'`);
  }

  // Seed "Default HUD" template if none exist
  const templateCount = (db.prepare('SELECT COUNT(*) as count FROM templates').get() as any).count;
  if (templateCount === 0) {
    const defaultBlocks = {
      scoreBar:        { visible: true, x: 960,  y: 16,   width: 600, height: 0, zIndex: 10, anchor: 'top-center' },
      radar:           { visible: true, x: 10,   y: 60,   width: 300, height: 0, zIndex: 10, anchor: 'top-left' },
      killFeed:        { visible: true, x: 1910, y: 60,   width: 350, height: 0, zIndex: 10, anchor: 'top-right' },
      teamLineupLeft:  { visible: true, x: 16,   y: 1064, width: 400, height: 0, zIndex: 10, anchor: 'bottom-left' },
      teamLineupRight: { visible: true, x: 1904, y: 1064, width: 400, height: 0, zIndex: 10, anchor: 'bottom-right' },
      playerStats:     { visible: true, x: 960,  y: 1064, width: 300, height: 0, zIndex: 10, anchor: 'bottom-center' },
      buyInfoLeft:     { visible: true, x: 16,   y: 1048, width: 400, height: 0, zIndex: 9,  anchor: 'bottom-left' },
      buyInfoRight:    { visible: true, x: 1904, y: 1048, width: 400, height: 0, zIndex: 9,  anchor: 'bottom-right' },
    };
    db.prepare(`INSERT INTO templates (name, blocks_json) VALUES (?, ?)`).run(
      'Default HUD',
      JSON.stringify(defaultBlocks)
    );
    console.log('✅ Seeded "Default HUD" template');
  }

  // Settings table
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Insert default settings if not exists
  const defaultSettings = {
    ct_color: '#3b82f6',
    t_color: '#f97316',
    primary_font: 'Inter',
    show_player_pictures: 'true',
    show_team_logos: 'true',
    rounds_to_win: '13',
    overtime_rounds_per_side: '3',
    max_regulation_rounds: '24',
  };

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)
  `);

  Object.entries(defaultSettings).forEach(([key, value]) => {
    insertSetting.run(key, value);
  });

  // Insert default teams if none exist
  const teamCount = (db.prepare('SELECT COUNT(*) as count FROM teams').get() as any).count;
  if (teamCount === 0) {
    const insertTeam = db.prepare('INSERT INTO teams (name, short_name) VALUES (?, ?)');
    insertTeam.run('Team 1', 'T1');
    insertTeam.run('Team 2', 'T2');
  }

  // Insert CS2 maps if none exist (active duty + reserve pool)
  // pos_x, pos_y, scale values from CS2 resource/overviews/ configs
  const cs2Maps = [
    { name: 'de_ancient', display_name: 'Ancient', active: 1, hasLower: false, pos_x: -2953, pos_y: 2164, scale: 5.0, threshold: null },
    { name: 'de_anubis', display_name: 'Anubis', active: 1, hasLower: false, pos_x: -2796, pos_y: 3328, scale: 5.22, threshold: null },
    { name: 'de_dust2', display_name: 'Dust II', active: 1, hasLower: false, pos_x: -2476, pos_y: 3239, scale: 4.4, threshold: null },
    { name: 'de_inferno', display_name: 'Inferno', active: 1, hasLower: false, pos_x: -2087, pos_y: 3870, scale: 4.9, threshold: null },
    { name: 'de_mirage', display_name: 'Mirage', active: 1, hasLower: false, pos_x: -3230, pos_y: 1713, scale: 5.0, threshold: null },
    { name: 'de_nuke', display_name: 'Nuke', active: 1, hasLower: true, pos_x: -3453, pos_y: 2887, scale: 7.0, threshold: -480 },
    { name: 'de_overpass', display_name: 'Overpass', active: 0, hasLower: false, pos_x: -4831, pos_y: 1781, scale: 5.2, threshold: null },
    { name: 'de_train', display_name: 'Train', active: 0, hasLower: true, pos_x: -2477, pos_y: 2392, scale: 4.7, threshold: -50 },
    { name: 'de_vertigo', display_name: 'Vertigo', active: 0, hasLower: true, pos_x: -3168, pos_y: 1762, scale: 4.0, threshold: 11720 },
    { name: 'de_cbble', display_name: 'Cobble', active: 0, hasLower: false, pos_x: -3615, pos_y: 2712, scale: 4.724792, threshold: null, icon: 'png' },
    { name: 'de_cache', display_name: 'Cache', active: 1, hasLower: false, pos_x: -2000, pos_y: 3250, scale: 5.5, threshold: null, icon: 'webp' },
  ];

  const insertMap = db.prepare(`
    INSERT OR IGNORE INTO cs2_maps (name, display_name, icon_url, radar_url, radar_lower_url, pos_x, pos_y, scale, threshold, in_active_pool)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Only a new database gets them, so deleted maps stay deleted.
  const hasMaps = db.prepare('SELECT 1 FROM cs2_maps LIMIT 1').get();
  if (!hasMaps) cs2Maps.forEach(({ name, display_name, active, hasLower, pos_x, pos_y, scale, threshold, icon = 'svg' }) => {
    const iconUrl = `/images/map_icons/map_icon_${name}.${icon}`;
    const radarUrl = `/images/radars/${name}.svg`;
    const radarLowerUrl = hasLower ? `/images/radars/${name}_lower.svg` : null;
    insertMap.run(name, display_name, iconUrl, radarUrl, radarLowerUrl, pos_x, pos_y, scale, threshold, active);
  });

  // Migration: maps pointed to the old radar PNG while the SVG was shown. Runs once, so a PNG chosen later stays.
  if (!db.pragma('user_version', { simple: true })) db.transaction(() => {
    for (const { name } of db.prepare('SELECT name FROM cs2_maps').all() as { name: string }[])
      for (const [column, level] of [['radar_url', ''], ['radar_lower_url', '_lower']]) {
        const file = `${name}${level}.svg`;
        if (fs.existsSync(path.join(__dirname, '../../images/radars', file)))
          db.prepare(`UPDATE cs2_maps SET ${column} = ? WHERE name = ? AND ${column} = ?`)
            .run(`/images/radars/${file}`, name, `/images/overheadmaps/${name}${level}_radar_psd.png`);
      }
    db.pragma('user_version = 1');
  })();

  db.transaction(()=>initRanking(db))();
  initializeCatalog(db);
  console.log('Database initialized successfully');
}

export default db;
