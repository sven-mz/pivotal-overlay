import {addColumns} from './database/columns';
import {matchExists} from './database/matches';
import db from './database/schema';
import {StationLink} from './stationLink';
import {keyCommands,sendConsole} from './thisPc';

/** Steam ID to number key, 0 being the tenth. */
export type Slots=Record<string,number>;
type Names=Record<number,string>;
type Place={id:number;name:string};
/** Where the keys of a match are, `station` null for the PC of the server. */
type Row={slots:string;station:number|null;port:number|null};

/** Why keys could not be changed, with the status for the answer. */
export class KeysError extends Error {constructor(readonly status:number,message:string){super(message);}}

const sorted=(slots:unknown)=>JSON.stringify(Object.entries(slots??{}).sort(([a],[b])=>a<b?-1:1));

/** The fixed number keys of the matches: which ones the HUD shows, and in which CS2 they are set.
    A row without slots means that the HUD shows the normal keys, but CS2 did not release the changed ones yet. */
class ObserverKeys {
  /** Matches whose keys are on their way to CS2. */
  private readonly changing=new Set<string>();

  install() {
    db.exec(`CREATE TABLE IF NOT EXISTS observer_slots (
      match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE, slots TEXT NOT NULL, station INTEGER, port INTEGER)`);
    addColumns(db,'observer_slots',['station INTEGER','port INTEGER']);
  }

  private row(match:string) {
    return db.prepare('SELECT slots,station,port FROM observer_slots WHERE match_id=?').get(match) as Row|undefined;
  }
  /** What the HUD shows. */
  slots(match:string):Slots {
    const row=this.row(match);
    return row?JSON.parse(row.slots):{};
  }
  /** Whether CS2 still has to release the keys, although the HUD already shows the normal ones. */
  pending(match:string) {return this.row(match)?.slots==='{}';}
  /** Whether somebody else changes the keys right now, or did since the page showed `was`. */
  changed(match:string,was:unknown) {
    return this.changing.has(match)||was!==undefined&&sorted(was)!==sorted(this.slots(match));
  }

  save(match:string,slots:Slots,station:number|null,port:number) {
    db.transaction(()=>{
      this.forget(match);
      // A CS2 has the keys of one match only.
      if(station!==null)db.prepare('DELETE FROM observer_slots WHERE station=?').run(station);
      db.prepare('INSERT INTO observer_slots(match_id,slots,station,port) VALUES (?,?,?,?)').run(match,JSON.stringify(slots),station,port);
    })();
  }
  private forget(match:string) {db.prepare('DELETE FROM observer_slots WHERE match_id=?').run(match);}

  /** Sets the keys in the CS2 of the match. The HUD shows them only once CS2 has accepted them. */
  async apply(match:string,slots:Slots,names:Names,port:number) {
    const station=this.paired(match);
    try {await this.send(match,station,port,names);}
    catch {
      throw new KeysError(502,'CS2 did not answer. Start it with -netconport '+port+(station?' on the PC of '+station.name+' and keep the app open there':' on this PC')+'. Nothing was changed.');
    }
    const exists=matchExists(match);
    if(station&&!db.prepare('SELECT 1 FROM stations WHERE id=? AND match_id=?').get(station.id,match)) {
      this.takeBack(match,exists,slots,station,port);
      throw new KeysError(409,'The match left '+station.name+' meanwhile. The keys there are being released.');
    }
    if(exists)this.save(match,slots,station?.id??null,port);
  }
  /** The match was deleted while its keys were on their way, or left the station. They must not stay there for the next one. */
  private takeBack(match:string,exists:boolean,slots:Slots,station:Place,port:number) {
    const link=StationLink.of(station.id);
    // Newer keys replace these, and must not be released after that.
    if(link.busy)return;
    if(!exists) {link.setKeys(station.name,port,{}).catch(()=>{});return;}
    this.save(match,slots,station.id,port);
    this.leave(match);
  }

  /** Gives CS2 its normal keys back, where the fixed ones were set: the match may have left that station since. */
  async release(match:string,port:number) {
    const station=this.holder(match);
    // Always frees the HUD, even when CS2 is already closed.
    db.prepare("UPDATE observer_slots SET slots='{}' WHERE match_id=?").run(match);
    try {await this.send(match,station,port,{});}
    catch {
      // Nobody can release the keys on a station that no longer exists.
      if(station&&!db.prepare('SELECT 1 FROM stations WHERE id=?').get(station.id))this.forget(match);
      throw new KeysError(502,'The HUD shows the normal keys again, but CS2 did not answer. Its number keys may still be changed. Release them again once it runs.');
    }
    this.forget(match);
  }
  /** The station of a match. Undefined when no app is paired with it, so CS2 is on the PC of the server. */
  private paired(match:string) {
    return db.prepare('SELECT id,name FROM stations WHERE match_id=? AND app IS NOT NULL').get(match) as Place|undefined;
  }
  /** The station that has the keys of a match, or would get them. Undefined for the PC of the server. */
  private holder(match:string):Place|undefined {
    const row=this.row(match);
    if(!row)return this.paired(match);
    if(row.station===null)return undefined;
    return db.prepare('SELECT id,name FROM stations WHERE id=?').get(row.station) as Place|undefined??{id:row.station,name:'a deleted station'};
  }

  /** The match leaves its station, or is about to be deleted, so the CS2 that has its keys gets the normal ones back.
      With `from`, only if that is this station. If it fails, they can still be released by hand. */
  leave(match:string,from?:number) {
    const row=this.row(match),station=this.holder(match);
    if(!row?.station||!row.port||!station||from!==undefined&&station.id!==from)return;
    StationLink.of(station.id).setKeys(station.name,row.port,{}).then(()=>{
      // The match may have got keys on another station meanwhile, which stay.
      if(this.row(match)?.station===station.id)this.forget(match);
    },()=>{});
  }

  private async send(match:string,station:Place|undefined,port:number,names:Names) {
    this.changing.add(match);
    try {await (station?StationLink.of(station.id).setKeys(station.name,port,names):sendConsole(port,keyCommands(names)));}
    finally {this.changing.delete(match);}
  }
}
export const observerKeys=new ObserverKeys();
