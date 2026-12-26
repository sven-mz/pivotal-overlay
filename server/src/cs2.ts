import db from './database/schema';

export {configName,hudConfigs,gsiConfig,findCs2,safeName,sendConsole,keyCommands} from './thisPc';

/* ---------- Players in the game data: coaches and spectator keys ---------- */

type Live = {name?:string;team?:string;observer_slot?:number;[key:string]:unknown};
type Players = Record<string,Live>;

export function installObserver() {
  db.exec(`CREATE TABLE IF NOT EXISTS observer_slots (
    match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE, slots TEXT NOT NULL, station INTEGER, port INTEGER)`);
  const columns = (db.pragma('table_info(observer_slots)') as {name:string}[]).map(c=>c.name);
  for (const column of ['station','port']) if (!columns.includes(column)) db.exec(`ALTER TABLE observer_slots ADD COLUMN ${column} INTEGER`);
}
/** Steam ID to number key, 0 being the tenth. */
export function fixedSlots(id:string):Record<string,number> {
  const row = db.prepare('SELECT slots FROM observer_slots WHERE match_id=?').get(id) as {slots:string}|undefined;
  return row ? JSON.parse(row.slots) : {};
}
/** The station whose CS2 has the keys of a match, null for the PC of the server. Undefined without fixed keys. */
export const keysAt = (id:string) => db.prepare('SELECT station,port FROM observer_slots WHERE match_id=?').get(id) as {station:number|null;port:number|null}|undefined;
/** The HUD shows the normal keys, but where CS2 still has the changed ones stays known until it has released them. */
export const freeSlots = (id:string) => {db.prepare("UPDATE observer_slots SET slots='{}' WHERE match_id=?").run(id);};
/** Whether CS2 did not release the keys of a match yet, although the HUD already shows the normal ones. */
export const keysLeft = (id:string) => !!db.prepare("SELECT 1 FROM observer_slots WHERE match_id=? AND slots='{}'").get(id);
export function saveSlots(id:string,slots:Record<string,number>,station:number|null=null,port:number|null=null) {
  db.transaction(()=>{
    db.prepare('DELETE FROM observer_slots WHERE match_id=?').run(id);
    if (!Object.keys(slots).length) return;
    // A CS2 has the keys of one match only.
    if (station!==null) db.prepare('DELETE FROM observer_slots WHERE station=?').run(station);
    db.prepare('INSERT INTO observer_slots(match_id,slots,station,port) VALUES (?,?,?,?)').run(id,JSON.stringify(slots),station,port);
  })();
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
