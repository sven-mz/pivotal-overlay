import 'dotenv/config';
import path from 'node:path';
import readlineSync from 'node:readline/promises';
import {listRecordings,readRecording,recordingsDir} from './recorder';

/**
 * Plays a recording into a match, as if CS2 sent it. Run the server first, then for example
 *   npm run replay -- --match <match id>                         the latest recording, in real time
 *   npm run replay -- --match <id> --file <name> --speed 4      four times as fast
 *   npm run replay -- --match <id> --from 600 --step            from minute 10, one packet per Enter
 *   npm run replay -- --list                                     the recordings there are
 * The match takes the scores of the recording, so use a test match, not one that is played for real.
 */
const args = process.argv.slice(2);
const option = (name:string) => {const i=args.indexOf('--'+name);return i<0?undefined:args[i+1];};
const flag = (name:string) => args.includes('--'+name);

async function main() {
  if (flag('list')) {
    for (const r of listRecordings()) console.log(r.file.padEnd(60),(r.size/1e6).toFixed(1)+' MB',r.recording?'(recording)':'');
    return;
  }
  const match = option('match');
  if (!match) throw Error('Name the match to play into: --match <match id>. --list shows the recordings.');
  const file = option('file') ?? listRecordings().find(r=>!r.recording)?.file;
  if (!file) throw Error('There is no recording in '+recordingsDir+' yet.');
  const speed = Number(option('speed') ?? 1), from = Number(option('from') ?? 0)*1000, step = flag('step');
  if (!(speed>0) || !(from>=0)) throw Error('--speed must be above 0 and --from a number of seconds.');
  const base = (option('server') ?? 'http://127.0.0.1:'+(process.env.SERVER_PORT || 3000)).replace(/\/$/,'');
  const key = process.env.ADMIN_KEY;
  const headers = {'Content-Type':'application/json',...key?{Authorization:'Bearer '+key}:{}};
  const answer = await fetch(base+'/api/gsi/token/'+encodeURIComponent(match),{method:'POST',headers,body:'{}'});
  if (!answer.ok) throw Error('The server gave no token for this match ('+answer.status+'). Is it running, does the match exist, and is ADMIN_KEY set?');
  const {token} = await answer.json() as {token:string};
  const ask = step ? readlineSync.createInterface({input:process.stdin,output:process.stdout}) : undefined;
  console.log('Playing',path.basename(file),'into',match,step?'one packet at a time':'at '+speed+'x speed');
  const began = Date.now();
  let sent = 0;
  for await (const {t,body} of readRecording(path.join(recordingsDir,path.basename(file)))) {
    if (t<from) continue;
    if (ask) await ask.question(`${clock(t)} ${describe(body)}  Enter for the next packet `);
    else {
      const wait = began+(t-from)/speed-Date.now();
      if (wait>0) await new Promise(next=>setTimeout(next,wait));
    }
    const res = await fetch(base+'/api/gsi',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,auth:{token}})});
    if (res.status>=400) console.warn(clock(t),'the server answered',res.status);
    if (++sent%500===0 && !ask) console.log(clock(t),sent,'packets');
  }
  ask?.close();
  console.log('Done,',sent,'packets.');
}

const clock = (ms:number) => {const s=Math.floor(ms/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
function describe(body:Record<string,unknown>) {
  const map = body.map as {name?:string;phase?:string;team_ct?:{score?:number};team_t?:{score?:number}}|undefined;
  const round = body.round as {phase?:string}|undefined;
  return map ? `${map.name} ${map.phase} CT ${map.team_ct?.score}-${map.team_t?.score} T, round ${round?.phase ?? '-'}` : 'no map';
}

main().catch(error=>{console.error(error instanceof Error?error.message:error);process.exit(1);});
