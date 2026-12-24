import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import db from './database/schema';

/* ---------- Players in the game data: coaches and spectator keys ---------- */

type Live = {name?:string;team?:string;observer_slot?:number;[key:string]:unknown};
type Players = Record<string,Live>;

export function installObserver() {
  db.exec(`CREATE TABLE IF NOT EXISTS observer_slots (
    match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE, slots TEXT NOT NULL)`);
}
/** Steam ID to number key, 0 being the tenth. */
export function fixedSlots(id:string):Record<string,number> {
  const row = db.prepare('SELECT slots FROM observer_slots WHERE match_id=?').get(id) as {slots:string}|undefined;
  return row ? JSON.parse(row.slots) : {};
}
export function saveSlots(id:string,slots:Record<string,number>) {
  if (Object.keys(slots).length) db.prepare('INSERT OR REPLACE INTO observer_slots VALUES (?,?)').run(id,JSON.stringify(slots));
  else db.prepare('DELETE FROM observer_slots WHERE match_id=?').run(id);
}

/** CS2 counts spectator slots from 0, the keys start at 1. A full server shows which of the two arrived:
    the five players of a side are 0 to 4 in one case and 1 to 5 in the other. */
export function countsFromZero(players:Players):boolean|undefined {
  const rows = Object.values(players).filter(p=>Number.isInteger(p?.observer_slot));
  if (rows.some(p=>p.observer_slot!>9)) return true;
  const side = (slots:number[]) => {
    const teams = slots.map(n=>rows.filter(p=>p.observer_slot===n)).map(found=>found.length===1?found[0].team:undefined);
    return teams.every(t=>t&&t===teams[0]) ? teams[0] : undefined;
  };
  const split = (a:number[],b:number[]) => {const x=side(a),y=side(b);return !!x&&!!y&&x!==y;};
  if (split([0,1,2,3,4],[5,6,7,8,9])) return true;
  if (split([1,2,3,4,5],[6,7,8,9,0])) return false;
  return undefined;
}
let fromZero = true;

/** Removes coaches and turns slots into the keys that select the players. */
export function seat(id:string,body:{allplayers?:Players;player?:Live & {steamid?:string}}) {
  const {allplayers,player} = body;
  if (!allplayers) return {allplayers,player,coaches:undefined};
  fromZero = countsFromZero(allplayers) ?? fromZero;
  const marked = new Set(db.prepare('SELECT steam_id FROM players WHERE is_coach=1 AND steam_id IS NOT NULL').pluck().all() as string[]);
  const fixed = fixedSlots(id), taken = new Set(Object.values(fixed));
  const key = (steam:string,slot:unknown) => {
    if (steam in fixed) return fixed[steam];
    if (!Number.isInteger(slot)) return undefined;
    const n = Number(slot)+(fromZero?1:0), own = n===10?0:n;
    // This key selects somebody else now, so the player has none.
    return taken.has(own) ? undefined : own;
  };
  const coaches:Players = {}, rest:Players = {};
  for (const [steam,p] of Object.entries(allplayers)) {
    // CS2 can add entries that are not players, such as `custom` with who joined and left.
    if (steam==='custom'||!p||typeof p!=='object') continue;
    if (marked.has(steam)) coaches[steam] = {name:p.name,team:p.team};
    else rest[steam] = {...p,observer_slot:key(steam,p.observer_slot)};
  }
  return {allplayers:rest,coaches:Object.keys(coaches).length?coaches:undefined,
    player:player?.steamid&&rest[player.steamid]?{...player,observer_slot:rest[player.steamid].observer_slot}:player};
}

/* ---------- Players who left the game ---------- */

export type Absent={steamid:string;name:string;team:string;since:number};
const rosters=new Map<string,{map:string;known:Record<string,{name:string;team:string}>;gone:Record<string,Absent>}>();
/** Players of this map who are no longer in the game data, most likely disconnected. Warmup and the end of a map start over,
    because players come and go there. A packet without players says nothing. */
export function absent(id:string,mapName:string,phase:string,players:Players|undefined,now=Date.now()):Absent[] {
  if (phase==='warmup'||phase==='gameover') {rosters.delete(id);return [];}
  let r=rosters.get(id);
  if (!r||r.map!==mapName) rosters.set(id,r={map:mapName,known:{},gone:{}});
  const here=Object.entries(players||{}).filter(([,p])=>p?.team==='CT'||p?.team==='T');
  if (here.length) {
    const present=new Set(here.map(([steam])=>steam));
    for (const [steam,p] of Object.entries(r.known)) if (!present.has(steam)) r.gone[steam]??={steamid:steam,...p,since:now};
    for (const [steam,p] of here) {delete r.gone[steam];r.known[steam]={name:String(p.name??''),team:String(p.team)};}
  }
  return Object.values(r.gone);
}
export const forgetAbsent=(id:string)=>rosters.delete(id);

/** Maps won as CS2 counts them, when the server keeps the series. Null when it does not. */
export function serverSeries(map:{team_ct?:{matches_won_this_series?:unknown};team_t?:{matches_won_this_series?:unknown}},team1Side:string):[number,number]|null {
  const ct=Number(map.team_ct?.matches_won_this_series),t=Number(map.team_t?.matches_won_this_series);
  if (!Number.isInteger(ct)||!Number.isInteger(t)||ct<0||t<0||ct+t===0) return null;
  return team1Side==='CT'?[ct,t]:[t,ct];
}

/* ---------- Number keys in CS2, over its local console port ---------- */

const keys = [1,2,3,4,5,6,7,8,9,0];
/** Names come from players, so nothing that could start another console command is allowed. */
export const safeName = (name:unknown):name is string =>
  typeof name==='string' && name.trim().length>0 && name.length<=64 && !/["';\\\p{Cc}\p{Zl}\p{Zp}]|\/\//u.test(name);
export function bindCommands(names:Record<number,string>) {
  return ['spec_usenumberkeys_nobinds false',...keys.flatMap(k=>names[k]===undefined?[]:
    [`alias pivotal_${k} "spec_player ${names[k]}; spec_mode 1"`,`bind "${k}" "pivotal_${k}"`])];
}
export const defaultBinds = () => [...keys.map(k=>`bind "${k}" "slot${k||10}"`),'spec_usenumberkeys_nobinds true'];

/** Only ever this PC: CS2 must run with -netconport. */
export function sendConsole(port:number,lines:string[]) {
  return new Promise<void>((resolve,reject)=>{
    const socket = net.connect({host:'127.0.0.1',port});
    socket.setTimeout(3000,()=>socket.destroy(new Error('timeout')));
    socket.on('error',reject);
    socket.on('data',()=>{});
    socket.on('connect',async()=>{
      for (const line of lines) {
        socket.write(line+'\r\n');
        await new Promise(next=>setTimeout(next,10));
      }
      socket.end(()=>resolve());
    });
  });
}

/* ---------- Game State Integration config ---------- */

export const configName = 'gamestate_integration_pivotaloverlay.cfg';
const parts = ['provider','map','map_round_wins','round','player_id','player_state','player_weapons','player_match_stats','allplayers',
  'allplayers_id','allplayers_state','allplayers_match_stats','allplayers_weapons','allplayers_position','phase_countdowns','allgrenades','bomb'];
export function gsiConfig(uri:string,token:string) {
  return `"PivotalOverlay"
{
  "uri" "${uri}"
  "timeout" "0.1"
  "buffer" "0"
  "throttle" "0"
  "heartbeat" "1.0"
  "data"
  {
${parts.map(p=>`    "${p}" "1"`).join('\n')}
  }
  "auth"
  {
    "token" "${token}"
  }
}
`;
}

/** Typed into the CS2 console as `exec hud_off` and `exec hud_on`: the game's own HUD would show below the overlay. */
export const hudConfigs:Record<string,string> = {
  'hud_off.cfg':`// Crosshair only: hides HUD, killfeed, radar, names, x-ray, Tab scoreboard
sv_cheats 1
cl_drawhud 1
cl_draw_only_deathnotices 1
cl_drawhud_force_deathnotices -1
cl_drawhud_force_radar -1
cl_drawhud_force_teamid_overhead -1
spec_show_xray 0
cl_show_observer_crosshair 2
unbind tab
echo "HUD OFF - crosshair only"
`,
  'hud_on.cfg':`// Restores the normal HUD
cl_drawhud 1
cl_draw_only_deathnotices 0
cl_drawhud_force_deathnotices 0
cl_drawhud_force_radar 0
cl_drawhud_force_teamid_overhead 0
spec_show_xray 1
bind tab +showscores
echo "HUD ON"
// Keep last: the commands above may need cheats enabled
sv_cheats 0
`};

function steamRoots() {
  if (process.env.STEAM_PATH) return [process.env.STEAM_PATH];
  const home = os.homedir();
  if (process.platform!=='win32') return [path.join(home,'.steam/steam'),path.join(home,'.local/share/Steam'),path.join(home,'Library/Application Support/Steam')];
  const roots = ['C:\\Program Files (x86)\\Steam'];
  try {
    const found = /SteamPath\s+REG_SZ\s+(.+)/.exec(execFileSync('reg',['query','HKCU\\Software\\Valve\\Steam','/v','SteamPath'],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}));
    if (found) roots.unshift(found[1].trim());
  } catch {/* Steam is not registered for this user. */}
  return roots;
}
/** The CS2 config folder. Steam lists further libraries, for example on other drives. */
export function findCs2() {
  for (const root of steamRoots()) {
    const libraries = [root];
    try {
      const list = fs.readFileSync(path.join(root,'steamapps','libraryfolders.vdf'),'utf8');
      for (const m of list.matchAll(/"path"\s+"([^"]+)"/g)) libraries.push(m[1].replace(/\\\\/g,'\\'));
    } catch {/* Only the main library. */}
    for (const library of libraries) {
      const folder = path.join(library,'steamapps','common','Counter-Strike Global Offensive','game','csgo','cfg');
      if (fs.existsSync(folder)) return folder;
    }
  }
  return null;
}
