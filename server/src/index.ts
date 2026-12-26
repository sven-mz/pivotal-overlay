import 'dotenv/config';
import './atStart';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import cors from 'cors';
import express, { Request, Response } from 'express';
import { onAir } from './current';
import { backupAtStart } from './database/backup';
import { hudsDir, syncHudTemplates } from './database/hudTemplates';
import db, { initializeDatabase } from './database/schema';
import { moveUploads, uploadsDir } from './database/uploads';
import { answerSearches } from './discovery';
import { downloadsRouter } from './downloads';
import { seedHuds } from './hudUpdates';
import { LiveMatch } from './liveMatch';
import { observerKeys } from './observerKeys';
import { game } from './onAir';
import { outputs } from './outputs';
import { dataDir, desktop } from './paths';
import { playbackRouter } from './playback';
import { installProduction } from './production';
import { stopRecordings } from './recorder';
import { backupsRouter } from './routes/backups';
import broadcastRouter from './routes/broadcast';
import directorRouter from './routes/director';
import { gsiRouter, installConfig, sendConfig } from './routes/gsi';
import hudsRouter from './routes/huds';
import mapsRouter from './routes/maps';
import matchMapsRouter from './routes/matchMaps';
import matchesRouter from './routes/matches';
import playersRouter from './routes/players';
import recordingsRouter from './routes/recordings';
import resultsRouter from './routes/results';
import settingsRouter from './routes/settings';
import { noticeOthers, setupRouter } from './routes/setup';
import teamsRouter from './routes/teams';
import tournamentsRouter from './routes/tournaments';
import uploadRouter from './routes/upload';
import { installStations, stationAppRouter, stationsRouter } from './stations';
import streamsRouter, { installStreams } from './streams';
import { keepTaken, RESTART } from './swap';

const app = express();
const PORT = parseInt(process.env.SERVER_PORT || '3000');
/** An extra port for the client, so links made while it still ran on its own keep working. */
const CLIENT_PORT = parseInt(process.env.CLIENT_PORT || '') || undefined;

backupAtStart(db);
// Initialize database
initializeDatabase();
installProduction();
observerKeys.install();
installStations();
installStreams();
// Only the standard database owns the files in the old folders.
if (!process.env.OVERLAY_DB && !dataDir) try { moveUploads(db); } catch (e) { console.warn('Uploads could not be moved to images/uploads:', (e as Error).message); }
seedHuds();
for (const {folder,error} of syncHudTemplates(db)) console.warn('HUD template', folder, 'skipped:', error);

// Middleware
const host = process.env.SERVER_HOST || '127.0.0.1';
const origins = (process.env.CLIENT_ORIGINS ||
  'http://localhost:5176,http://127.0.0.1:5176,http://localhost:4173,http://127.0.0.1:4173').split(',');
// Only this PC can reach a loopback server, so the key is optional there.
const open = !['127.0.0.1','localhost','::1'].includes(host);
const keyRequired = open || process.env.REQUIRE_ADMIN_KEY === 'true';
const adminKey = process.env.ADMIN_KEY || randomBytes(24).toString('hex');
if (keyRequired && !process.env.ADMIN_KEY) console.log('Temporary admin key:', adminKey);
const local = [PORT, CLIENT_PORT].flatMap(port => ['localhost','127.0.0.1'].map(name => `http://${name}:${port}`));
/** Whether a page may talk to this server. A page of this server on any address is only trusted with a key:
    without one, a website could point its own name at 127.0.0.1 and pass as such a page. */
const trusted = ({origin, host: own}: {origin?:string;host?:string}) => !origin || origins.includes(origin) || local.includes(origin) ||
  (keyRequired && origin === 'http://' + own);
app.use(cors({ origin: origins }));
app.use(noticeOthers);
app.get('/api/access', (_req, res) => {res.set('Cache-Control','no-store').json({keyRequired});});
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' ||
      (req.method === 'POST' && ['/gsi','/station-app/pair','/station-app/poll'].includes(req.path))) return next();
  if (!keyRequired) {
    // Without a key, browsers must not let other websites change local data.
    if (!trusted(req.headers)) return res.sendStatus(403);
    return next();
  }
  if (req.headers.authorization !== 'Bearer ' + adminKey) return res.sendStatus(401);
  next();
});
app.use(express.json());

// Serve uploaded files and pre-seeded images
app.use('/images/uploads', express.static(uploadsDir));
app.use('/images', express.static(path.join(__dirname, '../images')));
// HUD templates are code from others. The sandbox gives them no origin, so they cannot change anything through this API.
app.use('/huds', (_req, res, next) => {
  res.set({'Content-Security-Policy':'sandbox allow-scripts','Access-Control-Allow-Origin':'*','Cache-Control':'no-cache'});
  next();
}, express.static(hudsDir, {cacheControl:false}));

// Refresh overlay metadata after operator changes, without polling every asset.
app.use('/api',(req,res,next)=>{
  if(!['GET','HEAD'].includes(req.method) && !/^\/(director|gsi|playback|station-app)(\/|$)/.test(req.path)){
    res.on('finish',()=>{
      if(res.statusCode>=300) return;
      LiveMatch.sweep();
      outputs.refresh();
    });
  }
  next();
});
app.use('/api',broadcastRouter);

// API Routes
app.use('/api/teams', teamsRouter);
app.use('/api/players', playersRouter);
app.use('/api/matches', matchesRouter);
app.use('/api/matches/:matchId/maps', matchMapsRouter);
app.use('/api/streams', streamsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/huds', hudsRouter);
app.use('/api', tournamentsRouter);
app.use('/api/maps', mapsRouter);

app.use('/api', directorRouter);
app.use('/api/recordings', recordingsRouter);
app.use('/api/downloads', downloadsRouter);
app.use('/api/backups', backupsRouter({live:()=>onAir(LiveMatch.peek),restart:()=>{stopRecordings().then(()=>process.exit(RESTART));}}));
app.use('/api/setup', setupRouter({host,port:PORT,open}));
app.use('/api/matches', resultsRouter);

LiveMatch.restoreAll();
game.players = id => Object.keys(LiveMatch.peek(id).data.allplayers||{});
outputs.open({address:process.env.WS_PORT?{host,port:parseInt(process.env.WS_PORT)}:undefined,trusted,welcome:id=>LiveMatch.of(id).welcome});
export const wss = outputs.wss;

const install = installConfig(host, PORT);
app.use('/api/gsi', gsiRouter(install));
app.use('/api/station-app', stationAppRouter(id=>onAir(LiveMatch.peek).some(m=>m.id===id)));
app.use('/api/stations', stationsRouter({config:sendConfig,install,warning:id=>LiveMatch.peek(id).rejected,
  changed:(...ids)=>{for(const id of ids)if(id)LiveMatch.of(id).sendProgram();}}));
app.use('/api/playback', playbackRouter({
  receive:(id,body,at)=>LiveMatch.of(id).receive(body,undefined,at),
  clear:id=>LiveMatch.of(id).clear(),
  windows:id=>outputs.count(id,'director'),
  close:(id,again)=>{LiveMatch.remove(id);outputs.close(id,again);},
}));

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', instance: process.env.INSTANCE_ID, live: onAir(LiveMatch.peek).map(m=>m.name), clients: outputs.size, hasGameState: LiveMatch.anyData });
});

// The built client. In development Vite serves it, and an old build must not stand in for it.
const client = path.join(__dirname, '../../client/dist'), page = path.join(client, 'index.html');
if (__filename.endsWith('.js') && fs.existsSync(page)) {
  // The names of these files change with their content.
  app.use('/assets', express.static(path.join(client, 'assets'), { immutable: true, maxAge: '1y' }), (_req, res) => { res.sendStatus(404); });
  app.use(express.static(client, { index: false }));
  app.use((req, res, next) => {
    if (!['GET','HEAD'].includes(req.method) || /^\/(api|images|huds|health|feed)(\/|$)/.test(req.path) || !req.accepts('html')) return next();
    // Configs for CS2 need this port, also when the page came through another one.
    const html = fs.readFileSync(page, 'utf8').replace('<head>', `<head><meta name="server-port" content="${PORT}">${desktop ? '<meta name="desktop-app">' : ''}`);
    res.set('Cache-Control', 'no-cache').type('html').send(html);
  });
}

function listen(port: number, failed: (error: Error) => void) {
  const http = app.listen(port, host, (error?: Error) => error ? failed(error) : console.log('Listening on', host, port));
  // An import can be many gigabytes from a slow PC. Node cuts every request off after five minutes.
  http.requestTimeout = 3600000;
  outputs.attach(http);
  return http;
}
export const server = listen(PORT, error => { console.error('The server could not start:', error.message); process.exit(1); });
server.once('listening', keepTaken);
// Stations look for this server, but only one that lets other PCs in can be used by them.
if (open) answerSearches(PORT);
if (CLIENT_PORT && CLIENT_PORT !== PORT) listen(CLIENT_PORT, error => console.warn('Old links on port', CLIENT_PORT, 'do not work:', error.message));
