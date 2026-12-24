import type Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const file = process.env.OVERLAY_DB;
/** Uploaded images. A test database gets a folder of its own, so it can never delete the real files. */
export const uploadsDir = !file ? path.join(__dirname,'../../images/uploads')
  : file === ':memory:' ? path.join(os.tmpdir(),'pivotal-overlay-uploads') : path.join(path.resolve(path.dirname(file)),'uploads');
const before = ['../../uploads','../../data/uploads'].map(dir=>path.join(__dirname,dir));

const columns = [['teams','logo_url'],['players','picture_url'],['sponsors','logo'],
  ['cs2_maps','icon_url'],['cs2_maps','radar_url'],['cs2_maps','radar_lower_url']];

/** An image on this server, or a full https link, for example to a CDN. */
export function isImage(value:unknown):value is string {
  if (typeof value!=='string' || value.length>2000) return false;
  if (/^\/images\/[\w./-]+$/.test(value)) return true;
  if (!/^https:\/\/[^\s"'<>\\]+$/i.test(value) || !URL.canParse(value)) return false;
  const {username,password} = new URL(value);
  return !username && !password;
}
export const imageError = 'Upload an image or use a full https link.';
/** Image fields may also be empty. */
export const imagesFit = (...values:unknown[]) => values.every(v=>v==null || v==='' || isImage(v));

/** Uploads used to be in server/uploads under /uploads/, and for a short time in server/data/uploads. Moves the files and corrects the stored paths.
    Throws if a file cannot be moved. The paths stay as they are then, so the next start tries again. */
export function moveUploads(db:Database.Database,from=before,to=uploadsDir) {
  for (const dir of from) {
    if (!fs.existsSync(dir)) continue;
    fs.mkdirSync(to,{recursive:true});
    for (const name of fs.readdirSync(dir)) {
      const target = path.join(to,name);
      if (!fs.existsSync(target)) fs.renameSync(path.join(dir,name),target);
    }
  }
  db.transaction(()=>{
    for (const [table,column] of columns)
      db.exec(`UPDATE ${table} SET ${column}='/images'||${column} WHERE ${column} LIKE '/uploads/%'`);
    // Image settings of HUD templates are values in JSON.
    db.exec(`UPDATE hud_templates SET config=replace(config,'"/uploads/','"/images/uploads/') WHERE config LIKE '%"/uploads/%'`);
  })();
}

/** Deletes uploads that were replaced or removed. Call it after saving: files that anything still uses are kept. */
export function dropUploads(db:Database.Database,urls:unknown[],dir=uploadsDir) {
  for (const url of new Set(urls)) {
    const name = typeof url==='string' && /^\/images\/uploads\/([\w-]+\.\w+)$/.exec(url)?.[1];
    if (!name) continue;
    // The change itself is saved by now, so a file that cannot be deleted is no error.
    try {
      const used = columns.some(([table,column])=>db.prepare(`SELECT 1 FROM ${table} WHERE ${column}=?`).get(url)) ||
        db.prepare('SELECT 1 FROM hud_templates WHERE instr(config,@v) OR instr(manifest,@v)').get({v:JSON.stringify(url)});
      if (!used) fs.rmSync(path.join(dir,name),{force:true});
    } catch (e) { console.warn('Upload', name, 'could not be deleted:', (e as Error).message); }
  }
}
