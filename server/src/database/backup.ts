import type Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

type Reason = 'start' | 'map' | 'recovery' | 'restore';
/** All copies that are kept, and how many of them starts may take. Otherwise a server that keeps crashing would push out every copy of the show. */
const KEEP = 20, STARTS = 8;
const pattern = /^overlay-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z-(start|map|recovery|restore)\.db$/;
let last: Promise<void> = Promise.resolve(), failure: string | undefined;

/** The folder for the copies of a database file. */
export const backupsOf = (file: string) => path.join(path.dirname(path.resolve(file)), 'backups');
export const backupName = (reason: Reason) => `overlay-${new Date().toISOString().replace(/[:.]/g, '-')}-${reason}.db`;
const folder = (db: Database.Database) => db.memory ? undefined : backupsOf(db.name);
/** Newest first. The names begin with the time. */
const copies = (dir: string) => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => pattern.test(f)).sort().reverse() : [];

/** All copies of a database with their time, newest first. */
export function listBackups(db: Database.Database) {
  const dir = folder(db);
  return dir ? copies(dir).map(file => {
    const [, day, h, m, s, ms, reason] = pattern.exec(file)!;
    return {file, path: path.join(dir, file), time: Date.parse(`${day}T${h}:${m}:${s}.${ms}Z`), size: fs.statSync(path.join(dir, file)).size, reason: reason as Reason};
  }) : [];
}

/** Writes to another name first, so a copy that broke off never looks like a whole one. Old copies go only after a new one is safe. */
function finish(dir: string, part: string, reason: Reason) {
  fs.renameSync(part, path.join(dir, backupName(reason)));
  const all = copies(dir), starts = all.filter(f => f.endsWith('-start.db')).slice(STARTS);
  const rest = all.filter(f => !starts.includes(f));
  for (const file of [...starts, ...rest.slice(KEEP)]) fs.rmSync(path.join(dir, file), {force: true});
  failure = undefined;
}
function failed(error: unknown, part: string) {
  failure = 'The automatic backup failed: ' + (error as Error).message;
  console.error(failure);
  try { fs.rmSync(part, {force: true}); } catch {/* The next copy uses the same name and removes it. */}
}
/** Why the last copy failed, until one works again. */
export const backupError = () => failure;

/** Before the update of the tables, so a new version cannot spoil the only copy. Nothing changed since the last copy needs none. */
export function backupAtStart(db: Database.Database) {
  const dir = folder(db);
  if (!dir || !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table'").get()) return;
  const part = path.join(dir, 'unfinished.tmp');
  try {
    const newest = copies(dir)[0];
    if (newest && fs.statSync(path.join(dir, newest)).mtimeMs >= fs.statSync(db.name).mtimeMs) return;
    fs.mkdirSync(dir, {recursive: true});
    fs.rmSync(part, {force: true});
    db.prepare('VACUUM INTO ?').run(part);
    finish(dir, part, 'start');
  } catch (e) { failed(e, part); }
}
/** Copies in small steps, so the game data goes on meanwhile. Never rejects: a full disk must not stop the show. */
export function backup(db: Database.Database, reason: Reason): Promise<void> {
  const dir = folder(db);
  if (!dir) return Promise.resolve();
  const part = path.join(dir, 'unfinished.tmp');
  return last = last.then(async () => {
    try {
      fs.mkdirSync(dir, {recursive: true});
      fs.rmSync(part, {force: true});
      await db.backup(part);
      finish(dir, part, reason);
    } catch (e) { failed(e, part); }
  });
}
