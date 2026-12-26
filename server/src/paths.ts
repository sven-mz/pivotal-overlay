import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Everything the user creates, in one folder outside the program, so an update cannot touch it. Without DATA_DIR it stays in the project. */
export const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : undefined;
/** Set by the desktop app. Its users have no project folder and no terminal, so the texts differ. */
export const desktop = process.env.DESKTOP_APP === '1';
const file = process.env.OVERLAY_DB;

export const databaseFile = file || path.join(dataDir ?? path.join(__dirname,'../data'),'overlay.db');
export const recordingsDir = process.env.RECORDINGS_DIR || path.join(dataDir ?? path.join(__dirname,'../data'),'recordings');
/** Uploaded images. A test database gets a folder of its own, so it can never delete the real files. */
export const uploadsDir = file===':memory:' ? path.join(os.tmpdir(),'pivotal-overlay-uploads')
  : file ? path.join(path.resolve(path.dirname(file)),'uploads')
  : dataDir ? path.join(dataDir,'uploads') : path.join(__dirname,'../images/uploads');

const ownHuds = path.join(__dirname,'../../huds');
/** One folder per HUD template. The folder name is its slug. */
export const hudsDir = path.resolve(process.env.HUDS_DIR || (dataDir ? path.join(dataDir,'huds') : ownHuds));
/** A new data folder starts with the template to copy and its guide. */
export function seedHuds() {
  if (dataDir && !process.env.HUDS_DIR && !fs.existsSync(hudsDir)) fs.cpSync(ownHuds,hudsDir,{recursive:true});
}
