import db from './schema';

/** Adds the columns that a table from an older version does not have yet, such as "port INTEGER". */
export function addColumns(table:string,columns:string[]) {
  const there=(db.pragma(`table_info(${table})`) as {name:string}[]).map(c=>c.name);
  for(const column of columns)if(!there.includes(column.split(' ')[0]))db.exec(`ALTER TABLE ${table} ADD COLUMN ${column}`);
}
