import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {backupName,backupsOf} from './database/backup';
import {databaseFile,hudsDir,recordingsDir,uploadsDir} from './paths';
import {contentOf} from './sameFiles';

/* Puts other data in place of the current one. Everything is prepared in a folder next to the database first. Then the server stops, and its next
   start moves the files before anything opens them. A journal lists every move beforehand and stays until that server answers.
   So whatever goes wrong, even a power cut, the next start finds the journal and takes everything back. */
export const home = databaseFile===':memory:' ? undefined : path.dirname(path.resolve(databaseFile));
const at = (name:string) => path.join(home ?? path.join(os.tmpdir(),'pivotal-overlay-'+process.pid),name);
const ready = at('restore'), journal = at('restore.json');
/** For everything that is not finished yet. Emptied at every start. */
export const workDir = at('unfinished');
/** The name of the database in the prepared folder. The others are uploads, huds and recordings. */
export const DATABASE = 'overlay.db';
/** With this exit code the server asks to be started again. */
export const RESTART = 75;

type Step = [from:string,to:string];
let trying = false;

const pause = (ms:number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
export function move(from:string,to:string) {
  fs.mkdirSync(path.dirname(to),{recursive:true});
  for (let i = 0;;i++) {
    try {return fs.renameSync(from,to);}
    catch (e) {
      const {code} = e as NodeJS.ErrnoException;
      if (code==='EXDEV') break;
      // A virus scanner on Windows holds new files for a moment.
      if (i>9||!['EPERM','EACCES','EBUSY'].includes(code ?? '')) throw e;
      pause(100);
    }
  }
  // Recordings and HUDs can be on another disk.
  const part = path.join(path.dirname(to),'.'+path.basename(to)+'.part');
  fs.rmSync(part,{recursive:true,force:true});
  fs.cpSync(from,part,{recursive:true,preserveTimestamps:true});
  fs.renameSync(part,to);
  fs.rmSync(from,{recursive:true,force:true});
}
function write(state:{steps:Step[];undone?:boolean}) {
  fs.writeFileSync(journal+'.part',JSON.stringify(state));
  fs.renameSync(journal+'.part',journal);
}

/** The files that belong to a database that was not closed. */
const beside = (file:string) => ['-journal','-wal','-shm'].map(end=>file+end);

/** Where HUD folders go that are replaced. */
export const keptHuds = () => path.join(backupsOf(databaseFile),'huds-'+backupName('restore').slice(8,-11));

function plan() {
  const steps:Step[] = [], file = path.resolve(databaseFile), list = (name:string) => fs.existsSync(path.join(ready,name)) ? fs.readdirSync(path.join(ready,name)) : [];
  // Names of images and recordings are never used twice, so one that is here is the same. Nothing is taken away: older backups still need them.
  for (const [name,dir] of [['uploads',uploadsDir],['recordings',recordingsDir]]) for (const f of list(name))
    if (!fs.existsSync(path.join(dir,f))) steps.push([path.join(ready,name,f),path.join(dir,f)]);
  const kept = keptHuds();
  for (const f of list('huds')) {
    const from = path.join(ready,'huds',f), to = path.join(hudsDir,f);
    if (fs.existsSync(to)) {
      if (contentOf(from)===contentOf(to)) continue;
      steps.push([to,path.join(kept,f)]);
    }
    steps.push([from,to]);
  }
  // The current database becomes a backup itself, so not a single change is missing in it.
  try {
    const old = new Database(file,{fileMustExist:true});
    // Reading finishes what a crash left behind.
    try {old.prepare('SELECT count(*) FROM sqlite_master').get();} finally {old.close();}
  } catch {/* A broken one is kept as it is. */}
  const backup = path.join(backupsOf(file),backupName('restore')), extra = beside(backup);
  beside(file).forEach((f,i)=>{if (fs.existsSync(f)) steps.push([f,extra[i]]);});
  if (fs.existsSync(file)) steps.push([file,backup]);
  steps.push([path.join(ready,DATABASE),file]);
  return steps;
}
function undo(steps:Step[]) {
  const file = path.resolve(databaseFile);
  for (const [from,to] of [...steps].reverse()) {
    // Only what was moved is on the new side alone.
    if (!fs.existsSync(to)||fs.existsSync(from)) continue;
    if (to===file) for (const f of beside(file)) fs.rmSync(f,{force:true});
    move(to,from);
  }
  // From here on nothing may be taken back again, because the prepared files are deleted.
  write({steps:[],undone:true});
}
function clean() {
  fs.rmSync(ready,{recursive:true,force:true});
  fs.rmSync(journal,{force:true});
  fs.rmSync(workDir,{recursive:true,force:true});
}

/** Call it before anything opens the database. Returns why prepared data was not taken. Throws only if the old data could not be brought back. */
export function takePrepared():{error?:string} {
  if (!home) return {};
  if (fs.existsSync(journal)) {
    const {steps,undone} = JSON.parse(fs.readFileSync(journal,'utf8')) as {steps:Step[];undone?:boolean};
    if (!undone) undo(steps);
    clean();
    return {error:'The server could not start with the restored data, so everything is as it was before.'};
  }
  if (!fs.existsSync(path.join(ready,DATABASE))) {clean();return {};}
  let steps:Step[] = [];
  try {
    steps = plan();
    write({steps});
    for (const [from,to] of steps) move(from,to);
    trying = true;
    return {};
  } catch (e) {
    console.error('Restoring failed:',e);
    undo(steps);
    clean();
    return {error:'The data could not be restored, so everything is as it was before: '+(e as Error).message};
  }
}
/** The server answers, so the new data stays. Without that call the next start goes back. */
export function keepTaken() {
  if (!trying) return;
  fs.rmSync(journal);
  trying = false;
  // What is left over is removed by the next start at the latest.
  try {clean();} catch (e) {console.warn('Not removed:',(e as Error).message);}
}
// A server that breaks off with the new data asks for the start that goes back.
process.on('exit',()=>{if (trying) process.exitCode = RESTART;});

/** Hands over a folder with the new database and what belongs to it. The next start takes it. */
export function prepare(dir:string) {
  fs.rmSync(ready,{recursive:true,force:true});
  fs.renameSync(dir,ready);
}
