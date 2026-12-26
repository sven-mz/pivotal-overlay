import {randomUUID} from 'node:crypto';
import express,{type Response} from 'express';
import {Unreadable} from '../archive';
import {restored} from '../atStart';
import {exportData,readExport,takeBackup,takeExport} from '../dataFile';
import {listBackups} from '../database/backup';
import db from '../database/schema';
import {desktop} from '../paths';
import {home,prepare} from '../swap';

/** Another one after every start, so a page can tell when the restored data is there. */
const run = randomUUID();
/** The app and `npm start` start a server again that asks for it. */
const restarts = desktop||process.env.RESTARTS==='1';
const full = (res:Response,what:string,e:unknown) => {
  console.error(what+':',e);
  if (!res.headersSent&&!res.destroyed) res.status(500).json({error:what+'. Check the free disk space.'});
};

/** Backups of the database, and the whole data folder as one file. `restart` ends the server, and the next start takes what was prepared. */
export function backupsRouter({live,restart}:{live:()=>{name:string}[];restart:()=>void}) {
  const router = express.Router();
  let reading = false, leaving = false;
  router.get('/',(_req,res)=>{res.set('Cache-Control','no-store').json({run,restarts,error:restored.error,list:listBackups(db).map(({path:_,...b})=>b)});});
  router.post('/export',async(req,res)=>{
    try {res.json(await exportData(db,req.body?.recordings===true));} catch (e) {full(res,'The export could not be made',e);}
  });
  /** The body is the file itself. Nothing changes yet: the answer tells what is in it. */
  router.put('/import',async(req,res)=>{
    if (reading) return res.status(409).json({error:'Another import is being read. Wait until it is done.'});
    reading = true;
    try {return res.json(await readExport(req));}
    catch (e) {return e instanceof Unreadable ? res.headersSent||res.destroyed ? undefined : res.status(400).json({error:e.message}) : full(res,'The file could not be read',e);}
    finally {reading = false;}
  });
  /** Takes a backup as `file`, or an export that was read before as `import`. */
  router.post('/restore',(req,res)=>{
    const {file,import:id,live:known} = req.body ?? {};
    if (!home||leaving) return res.status(409).json({error:leaving?'The server is restarting already.':'This server keeps its data in memory only.'});
    const backup = listBackups(db).find(b=>b.file===file), names = live().map(m=>m.name);
    if (!backup&&!takeExport(String(id))) return res.status(404).json({error:file?'This backup is gone.':'Choose the file again.'});
    if (names.length&&known!==true) return res.status(409).json({live:true,error:`${names.join(' and ')} ${names.length>1?'are':'is'} live. The overlay leaves the stream until the server is back, and running recordings end.`});
    let dir;
    try {dir = backup ? takeBackup(backup.path) : takeExport(String(id))!;}
    catch (e) {console.error('Restore:',e);return res.status(400).json({error:'This backup is damaged or could not be copied. Nothing was changed.'});}
    try {prepare(dir);} catch (e) {return full(res,'The backup could not be prepared',e);}
    leaving = true;
    res.once('close',restart);
    return res.json({restarts});
  });
  return router;
}
