import type Database from 'better-sqlite3';
import BetterSqlite from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import zlib from 'node:zlib';
import {pack,unpack,Unreadable,type Entry} from './archive';
import {offerDownload} from './downloads';
import {hudsDir,uploadsDir} from './paths';
import {listRecordings,recordingName,recordingsDir} from './recorder';
import {filesIn} from './sameFiles';
import {DATABASE,workDir} from './swap';

/* The whole data folder as one file, and back. */
const ABOUT = 'pivotal-overlay.json', FORMAT = 1;

/** What may be in the file. Names of images are given by the server, so nothing else is served from there. */
function belongs(name:string) {
  const [folder,...rest] = name.split('/'), file = rest.join('/');
  return name===DATABASE || name===ABOUT || folder==='huds'&&!!file&&!rest.some(part=>part.startsWith('.')) ||
    folder==='uploads'&&/^[\w-]+\.(png|jpe?g|webp|svg|gif)$/i.test(file) || folder==='recordings'&&recordingName(file)===file;
}
function* entries(database:string,recordings:boolean):Generator<Entry> {
  yield {name:ABOUT,from:Buffer.from(JSON.stringify({format:FORMAT,created:new Date().toISOString()},null,2)+'\n')};
  yield {name:DATABASE,from:database};
  const all = (folder:string,dir:string,files=filesIn(dir)) => files.map(f=>({name:folder+'/'+f,from:path.join(dir,f)})).filter(e=>belongs(e.name));
  yield* all('uploads',uploadsDir);
  yield* all('huds',hudsDir);
  // A running one is not whole yet.
  if (recordings) yield* all('recordings',recordingsDir,listRecordings().filter(r=>!r.recording).map(r=>r.file));
}
/** Copies the database at once, so a full disk is reported before the download starts. */
export async function exportData(db:Database.Database,recordings:boolean) {
  const copy = path.join(workDir,`export-${randomUUID()}.db`), drop = () => fs.rmSync(copy,{force:true});
  fs.mkdirSync(workDir,{recursive:true});
  try {await db.backup(copy);} catch (e) {drop();throw e;}
  return offerDownload(res=>{
    res.attachment(`pivotal-overlay-${new Date().toISOString().slice(0,10)}.tar.gz`);
    // A download that breaks off is reported by the browser. Images and recordings are packed already, so the fastest level is enough.
    pipeline(Readable.from(pack(entries(copy,recordings))),zlib.createGzip({level:1}),res)
      .catch(e=>console.error('Export:',(e as Error).message)).finally(drop);
  },drop);
}

/** Opens a database to see that it is whole and one of this program. */
function check(file:string) {
  const db = new BetterSqlite(file,{readonly:true,fileMustExist:true});
  try {
    if (db.pragma('quick_check',{simple:true})!=='ok') throw Error('Damaged');
    const [matches,teams] = ['matches','teams'].map(table=>db.prepare('SELECT count(*) FROM '+table).pluck().get() as number);
    return {matches,teams};
  } finally {db.close();}
}
const folderOf = (id:string) => path.join(workDir,'import-'+id);

/** Puts a backup in a folder for the next start. */
export function takeBackup(file:string) {
  const dir = folderOf(randomUUID());
  fs.mkdirSync(dir,{recursive:true});
  try {
    const copy = path.join(dir,DATABASE), {atime,mtime} = fs.statSync(file);
    fs.copyFileSync(file,copy);
    // With the time of the backup the next start knows that there is a copy already.
    fs.utimesSync(copy,atime,mtime);
    check(copy);
    return dir;
  } catch (e) {
    fs.rmSync(dir,{recursive:true,force:true});
    throw e;
  }
}
/** Unpacks an export next to the current data, which stays as it is, and tells what is in it. */
export async function readExport(content:Readable) {
  const id = randomUUID(), dir = folderOf(id), count = (name:string) => filesIn(path.join(dir,name)).length;
  // Only the last one that was read can be taken.
  if (fs.existsSync(workDir)) for (const old of fs.readdirSync(workDir)) if (old.startsWith('import-')) fs.rmSync(path.join(workDir,old),{recursive:true,force:true});
  fs.mkdirSync(dir,{recursive:true});
  try {
    try {await pipeline(content,zlib.createGunzip(),source=>unpack(source,dir,belongs));}
    catch (e) {throw (e as NodeJS.ErrnoException).code?.startsWith('Z_') ? new Unreadable('The file is damaged or no export of Pivotal Overlay.') : e;}
    let about, numbers;
    try {about = JSON.parse(fs.readFileSync(path.join(dir,ABOUT),'utf8'));} catch {throw new Unreadable('This is no export of Pivotal Overlay.');}
    if (about.format!==FORMAT) throw new Unreadable('This export is from a newer version. Update Pivotal Overlay first.');
    try {numbers = check(path.join(dir,DATABASE));} catch {throw new Unreadable('The database in this export is damaged.');}
    return {id,created:String(about.created),...numbers,images:count('uploads'),recordings:count('recordings'),
      huds:fs.existsSync(path.join(dir,'huds')) ? fs.readdirSync(path.join(dir,'huds'),{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>e.name) : []};
  } catch (e) {
    fs.rmSync(dir,{recursive:true,force:true});
    throw e;
  }
}
/** The folder of an export that was read, or undefined once it is gone. */
export const takeExport = (id:string) => /^[\w-]{36}$/.test(id)&&fs.existsSync(path.join(folderOf(id),DATABASE)) ? folderOf(id) : undefined;
