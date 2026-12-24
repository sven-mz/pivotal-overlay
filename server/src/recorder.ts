import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';

/** Raw game data of a match, packet by packet, to look at real data or play a match again without CS2.
    One gzip file per recording: each line is `{"t":ms since the start,"body":packet without its token}`. */
export const recordingsDir = process.env.RECORDINGS_DIR || path.join(__dirname, '../data/recordings');

/** The match a recording is played in from the Director, and the real match it is a copy of. */
export const playback:{id:string;source:string|null} = {id:'demo-playback',source:null};
/** The match a recording was made of, from its file name. */
export const sourceOf = (file:string) => /^(.+)-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.jsonl\.gz$/.exec(file)?.[1];

type Recording = {file:string;started:number;packets:number;out:zlib.Gzip;done:Promise<void>;last?:string};
const running = new Map<string,Recording>();
/** Why the last recording of a match broke off, until the next one starts. */
const failed = new Map<string,string>();

const stamp = (now:number) => new Date(now).toISOString().replace(/[:.]/g,'-').replace(/-\d{3}Z$/,'');

export function startRecording(id:string,now=Date.now()) {
  if (running.has(id)) return status(id);
  fs.mkdirSync(recordingsDir,{recursive:true});
  const file = id.replace(/[^\w-]/g,'')+'-'+stamp(now)+'.jsonl.gz';
  const out = zlib.createGzip();
  const sink = out.pipe(fs.createWriteStream(path.join(recordingsDir,file)));
  // The file is complete only once gzip has written its end to the disk.
  const done = new Promise<void>((resolve,reject)=>{sink.on('finish',resolve);sink.on('error',reject);out.on('error',reject);});
  // A full disk ends the recording, never the server.
  done.catch((error:Error)=>{
    console.error('Recording',file,'stopped:',error.message);
    failed.set(id,'The recording stopped: '+error.message);
    if (running.get(id)?.out===out) running.delete(id);
    out.destroy();
    sink.destroy();
  });
  failed.delete(id);
  running.set(id,{file,started:now,packets:0,out,done});
  return status(id);
}

/** Rejects when the end of the file could not be written. */
export async function stopRecording(id:string) {
  const r = running.get(id);
  if (!r) return status(id);
  running.delete(id);
  r.out.end();
  await r.done;
  return {recording:false,last:r.file,packets:r.packets};
}

/** Keeps a packet of a running recording. CS2 repeats an unchanged state as a heartbeat, that is kept only as time passing. */
export function recordPacket(id:string,body:Record<string,unknown>,now=Date.now()) {
  const r = running.get(id);
  if (!r) return;
  const {auth:_auth,...rest} = body;
  const {timestamp:_t,...provider} = (rest.provider ?? {}) as Record<string,unknown>;
  const same = JSON.stringify({...rest,provider});
  if (same===r.last) return;
  r.last = same;
  r.packets++;
  r.out.write(JSON.stringify({t:now-r.started,body:rest})+'\n');
}

export function status(id:string) {
  const r = running.get(id);
  return r ? {recording:true,file:r.file,started:r.started,packets:r.packets} : {recording:false,error:failed.get(id)};
}

export function listRecordings() {
  if (!fs.existsSync(recordingsDir)) return [];
  return fs.readdirSync(recordingsDir).filter(f=>f.endsWith('.jsonl.gz')).map(file=>{
    const info = fs.statSync(path.join(recordingsDir,file));
    return {file,size:info.size,modified:info.mtimeMs,recording:[...running.values()].some(r=>r.file===file)};
  }).sort((a,b)=>b.modified-a.modified);
}

/** Reads a recording back, packet by packet, from a time in ms on. A recording cut off by a crash is read up to where it ends. */
export async function* readRecording(file:string,from=0):AsyncGenerator<{t:number;body:Record<string,unknown>}> {
  const source = fs.createReadStream(file), unzipped = zlib.createGunzip({finishFlush:zlib.constants.Z_SYNC_FLUSH});
  const lines = readline.createInterface({input:unzipped,crlfDelay:Infinity});
  let failure:Error|undefined;
  const fail = (error:Error) => {failure ??= error;lines.close();};
  source.on('error',fail);
  unzipped.on('error',fail);
  source.pipe(unzipped);
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      // Skipped lines are not parsed, which makes the way to a late round short.
      const time = /^\{"t":(\d+)/.exec(line);
      if (time && Number(time[1])<from) continue;
      let packet;
      try {packet = JSON.parse(line);} catch {return;}
      yield packet;
    }
    if (failure) throw failure;
  } finally {
    lines.close();
    source.destroy();
    unzipped.destroy();
  }
}
