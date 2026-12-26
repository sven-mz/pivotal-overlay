import type Database from 'better-sqlite3';
import {addColumns} from './columns';

export function initRanking(db:Database.Database) {
  for(const [table,cols] of Object.entries({
    teams:['hltv_profile TEXT','valve_rank INTEGER','valve_points INTEGER'],
    players:['hltv_profile TEXT','country TEXT','is_coach INTEGER NOT NULL DEFAULT 0']
  })) {
    const fields=db.pragma('table_info('+table+')') as {name:string;notnull:number}[];
    if(fields.some(c=>c.name==='steam_id'&&c.notnull))
      db.exec('ALTER TABLE players ALTER COLUMN steam_id DROP NOT NULL');
    addColumns(db,table,cols);
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS '+table+'_hltv ON '+table+'(hltv_profile)');
  }
}
