import type Database from 'better-sqlite3';

/** Adds the columns that a table from an older version does not have yet, such as "port INTEGER". Returns the names of the added ones. */
export function addColumns(db:Database.Database,table:string,columns:string[]) {
  const there=(db.pragma(`table_info(${table})`) as {name:string}[]).map(c=>c.name),name=(column:string)=>column.split(' ')[0];
  const missing=columns.filter(c=>!there.includes(name(c)));
  for(const column of missing)db.exec(`ALTER TABLE ${table} ADD COLUMN ${column}`);
  return missing.map(name);
}
