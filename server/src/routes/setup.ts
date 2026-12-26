import os from 'node:os';
import path from 'node:path';
import {Router,type RequestHandler} from 'express';
import {configName,cs2Folder} from '../cs2';
import {stationByToken} from '../stations';
import {installedConfig,matchOf} from './gsi';

/** When another PC last reached this server, which is the only sure sign that it can. On this PC both ends have the same address. */
let reached: number|undefined;
export const noticeOthers:RequestHandler = (req, _res, next) => {
  const {remoteAddress: from, localAddress: own} = req.socket;
  if (from && from !== own && !/^(::1$|(::ffff:)?127\.)/.test(from)) reached = Date.now();
  next();
};

/** What this PC needs for a show, for the setup check. It says whose config is installed, never its token or where it is.
    `open` tells whether other PCs are let in. */
export function setupRouter({host,port,open}:{host:string;port:number;open:boolean}) {
  const router = Router();
  /** Whether a config leads to this server, through any address of this PC. */
  function leadsHere(uri:string) {
    if (!URL.canParse(uri)) return false;
    const url = new URL(uri), own = Object.values(os.networkInterfaces()).flatMap(list=>list ?? []).map(a=>a.address);
    return url.port===String(port) && ['localhost','127.0.0.1','[::1]',host,...own].includes(url.hostname);
  }
  router.get('/', (_req, res) => {
    const folder = cs2Folder(), config = folder ? installedConfig(path.join(folder,configName)) : undefined;
    res.set('Cache-Control','no-store').json({cs2:!!folder,
      config:config ? {match:matchOf(config.token),station:stationByToken(config.token)?.name ?? null,here:leadsHere(config.uri)} : null,
      network:{open,port,reached:reached===undefined ? null : Date.now()-reached}});
  });
  return router;
}
