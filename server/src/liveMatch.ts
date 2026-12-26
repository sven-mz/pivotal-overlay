import {absent,forgetAbsent,seat,serverSeries,type Absent} from './cs2';
import {backup,backupError} from './database/backup';
import {matchExists} from './database/matches';
import db from './database/schema';
import {applyMap,mismatch,playInstead,reopen,validMap,type Wrong} from './matchEngine';
import {observerKeys} from './observerKeys';
import {outputs} from './outputs';
import {mapStats} from './playerStats';
import {cardChanged,changeProgram,conflicts,forget,initial,lineup,playing,record,recover,release,restore,settle,since,sponsored,stageOf,standardCard,type Place,type Program} from './production';
import {playback} from './recorder';
import {accept,stationOf,stationSettings,type Station} from './stations';

/** At half time CS2 swaps the maps won a moment after the scores. Only a difference that lasts this long is a real one. */
const SETTLED=3000;
/** CS2 repeats its data every second. A map that is no longer sent is no longer played. */
const REPEATED=10000;
type Series={status:string;wins1:number;wins2:number};

/** What the server knows about a match while it runs: its last game data, what is wrong with that data, and what the Director chose.
    The results are in the database. */
export class LiveMatch {
  private static readonly all=new Map<string,LiveMatch>();
  /** The same object for a match until it is deleted. */
  static of(id:string) {
    let match=this.all.get(id);
    if(!match)this.all.set(id,match=new LiveMatch(id));
    return match;
  }
  /** For questions about any ID. Unlike `of` it keeps nothing for a match that was never on. */
  static readonly peek=(id:string)=>LiveMatch.all.get(id)??new LiveMatch(id);
  static get anyData() {return [...this.all.values()].some(m=>m.latest);}
  /** Forgets the matches that were deleted. */
  static sweep() {for(const id of this.all.keys())if(!matchExists(id))this.remove(id);}
  static remove(id:string) {this.of(id).drop();this.all.delete(id);}
  /** Goes on where the server stopped. */
  static restoreAll() {
    for(const {match_id,snapshot} of db.prepare('SELECT * FROM results').all() as {match_id:string;snapshot:string}[])this.of(match_id).latest=snapshot;
    for(const {match_id,program,held} of db.prepare('SELECT match_id,program,held FROM production').all() as {match_id:string;program:string|null;held:number}[]){
      const match=this.of(match_id);
      match.held=held===1;
      if(program!==null)match.program=restore(program);
    }
    for(const id of db.prepare("SELECT id FROM matches WHERE status='live'").pluck().all() as string[]){
      const match=this.of(id);
      if(!match.held)match.lost=Date.now();
    }
  }

  /** The last message with game data, as the outputs got it. */
  latest?:string;
  /** When the last packet arrived. */
  seen?:number;
  /** Score recovery ignores CS2 until the operator goes on. */
  held=false;
  /** What the Director chose. Undefined while nobody has changed anything. */
  program?:Program;
  /** Why the last packet did not count. */
  rejected?:string;
  /** The map was on when the server started, with the time of the start. Its last game data is gone,
      so without this an output could not tell that data is missing. */
  private lost?:number;
  private wrong?:Wrong&{at:number};
  /** Players gone from the game data. */
  private missing?:Absent[];
  /** The series score of the CS2 server differs from ours. */
  private disagree?:{text:string;since:number};
  /** Where the match stood in its last packet. */
  private place?:Place;
  private constructor(readonly id:string) {}

  /** The last game data. Empty without any. */
  get data() {return JSON.parse(this.latest||'{}');}
  private get series() {
    return db.prepare(`SELECT status,
      (SELECT COUNT(*) FROM match_maps WHERE match_id=m.id AND winner_team=1) AS wins1,
      (SELECT COUNT(*) FROM match_maps WHERE match_id=m.id AND winner_team=2) AS wins2
      FROM matches m WHERE id=?`).get(this.id) as Series|undefined;
  }
  /** Since when a match waits for game data after a restart. Between two maps silence is normal. */
  private get lostSince() {
    return this.lost!==undefined&&db.prepare("SELECT 1 FROM match_maps WHERE match_id=? AND status='live'").get(this.id)?this.lost:undefined;
  }
  /** The map that CS2 plays right now instead of the expected one. */
  private get wrongNow() {return this.wrong&&Date.now()-this.wrong.at<REPEATED?this.wrong:undefined;}

  /** The program as outputs and the Director get it, with the rules and player card limits that count for this match.
      What the match sets itself comes first, then its station, then the standard. */
  get outgoing() {
    const program=this.program||initial,station=stationSettings(this.id);
    return {...program,lost:this.lostSince,rules:{...station?.rules,...program.rules},ownRules:Object.keys(program.rules),station:station?.name,
      card:program.ownCard??station?.card??standardCard,cardStation:!program.ownCard&&station?.card?station.name:undefined};
  }
  sendProgram() {outputs.send(this.id,this.programMessage);}
  private get programMessage() {return JSON.stringify({director:this.outgoing,sent:Date.now()});}
  /** Every window starts over without game data. */
  private sendReset() {outputs.send(this.id,JSON.stringify({reset:true,director:this.outgoing}));}
  /** What a window gets when it connects. */
  get welcome() {
    const messages:string[]=[];
    if(this.program||stationSettings(this.id)||this.lostSince)messages.push(this.programMessage);
    // The send time lets an output on another computer correct its clock.
    if(this.latest)messages.push(this.latest.slice(0,-1)+',"sent":'+Date.now()+'}');
    return messages;
  }

  get diagnostics() {
    const {seen,disagree}=this;
    return {age:seen===undefined?null:Date.now()-seen,held:this.held,
      warning:this.rejected??(disagree&&seen!==undefined&&seen-disagree.since>=SETTLED?disagree.text:undefined),
      wrong:this.wrongNow,backup:backupError(),
      absent:this.missing?.map(p=>({...p,for:Date.now()-p.since})),
      outputs:outputs.count(this.id,'output'),fixed:outputs.following,station:stationOf(this.id),keysLeft:observerKeys.pending(this.id)||undefined};
  }

  /** Changes the program as the Director asks. Returns the status of a refusal, with a text when somebody else was faster. */
  change(patch:Record<string,unknown>):{status:number;error?:string}|undefined {
    const {map}=this.data,program=this.program||initial,{card}=this.outgoing;
    if(typeof patch.focus==='boolean'&&map?.phase!=='live')return {status:409};
    if(conflicts(program,patch)||cardChanged(card,patch.card))return {status:409,error:'Somebody else just changed this. Check it and try again.'};
    const next=changeProgram(program,patch,map,card);
    if(!next)return {status:400};
    this.save(next);
  }
  private save(program:Program) {
    db.prepare('INSERT INTO production(match_id,program) VALUES (?,?) ON CONFLICT(match_id) DO UPDATE SET program=excluded.program')
      .run(this.id,JSON.stringify(program));
    this.program=program;
    this.sendProgram();
  }

  /** Forgets the game data. */
  private drop() {
    this.latest=this.seen=this.rejected=this.lost=this.wrong=this.missing=this.disagree=this.place=undefined;
    forget(this.id);forgetAbsent(this.id);
  }
  /** CS2 counts again after score recovery. */
  resume() {
    this.held=false;
    db.prepare('UPDATE production SET held=0 WHERE match_id=?').run(this.id);
  }
  /** Starts over, for another part of a recording. */
  clear() {
    this.drop();
    this.resume();
    db.prepare('DELETE FROM results WHERE match_id=?').run(this.id);
    this.sendReset();
  }
  /** Plays the map that CS2 sends instead of the expected one. False when it is no longer sent. */
  playInstead(map:unknown) {
    const now=this.wrongNow;
    if(now?.kind!=='other'||now.map!==map)return false;
    playInstead(this.id,now.map);
    this.wrong=this.rejected=undefined;
    return true;
  }
  /** Opens a finished map again. */
  reopen(map:number) {
    reopen(this.id,map);
    this.drop();
    this.sendReset();
  }
  /** Resets a map or sets its score. CS2 is ignored until the operator goes on. */
  recover(action:'reset'|'restore',map:number,a:number,b:number) {
    recover(this.id,action,map,a,b);
    this.held=true;this.program=undefined;
    this.drop();
    this.sendReset();
  }

  /** The last game data also holds the result, so the result scene shows what was set by hand. `score` is null when it was removed. */
  correct(name:string,score:number[]|null) {
    const last=this.data,map=last.map,same=map?.name===name;
    // The map that was on before a restart may be over now.
    if(!map&&this.lost!==undefined)return this.sendProgram();
    if(!map||(!same&&map.phase!=='gameover'))return;
    if(same&&!score){
      this.latest=this.seen=undefined;forget(this.id);
      db.prepare('DELETE FROM results WHERE match_id=?').run(this.id);
      return this.sendReset();
    }
    if(same&&score){
      [map.team_ct.score,map.team_t.score]=last.team1Side==='T'?[score[1],score[0]]:score;
      // CS2 may still be playing, but for the show this map is over.
      if(map.phase!=='gameover'){map.phase='gameover';last.received=last.since=Date.now();}
    }
    this.finish(JSON.stringify({...last,result:this.series}));
  }
  private finish(message:string) {
    db.prepare('INSERT OR REPLACE INTO results VALUES (?,?)').run(this.id,message);
    this.show(message);
  }
  private show(message:string) {
    this.latest=message;
    outputs.send(this.id,message);
  }

  /** Takes a packet and returns the status for CS2. `at` is the time in a recording. */
  receive(body:any,station?:Station,at?:number) {
    const {id}=this,{map}=body;
    if(this.held||!map)return 204;
    if(!validMap(map))return 400;
    if(station&&!accept(station,map))return 204;
    const team1Side=applyMap(id,map,body.round?.phase);
    if(!team1Side){this.reject(map);return 204;}
    this.rejected=this.wrong=undefined;
    const seated=seat(id,body);
    this.missing=absent(id,map.name,map.phase,seated.allplayers);
    const received=Date.now(),known=this.seen!==undefined;
    this.compareSeries(map,team1Side,received);
    this.seen=received;
    this.lost=undefined;
    const began=since(id,body,received),inPlay=playing(body);
    // After a restart of the server the first packet says nothing about when the moment began.
    this.moveOn({stage:stageOf(body),map:map.name},known&&began===received&&inPlay);
    const final=map.phase==='gameover',before=final?this.data:undefined;
    // At the end CS2 may send the map once more without its players.
    const allplayers=before?.map?.name===map.name&&!Object.keys(body.allplayers||{}).length?before.allplayers:seated.allplayers;
    const events=record(id,{...body,team1Side,allplayers},this.outgoing.card,at);
    // While a round is over its last numbers can still change. Otherwise one look per round is enough.
    const ended=final||body.round?.phase==='over',warmup=map.phase==='warmup';
    const numbers=warmup?undefined:mapStats(id,map.name,[map.name,map.team_ct.score,map.team_t.score,ended&&received].join('/'));
    const message=JSON.stringify({...body,player:seated.player,coaches:seated.coaches,director:undefined,refresh:undefined,reset:undefined,sent:undefined,
      received,since:began,sponsored:inPlay?undefined:sponsored(id),series:warmup?lineup(id):undefined,events,...numbers,
      // The kill map and the replay are scenes for breaks, so a live round does not carry them.
      ...(body.round?.phase==='live'&&{kills:undefined,replay:undefined}),
      team1Side,allplayers,result:final?this.series:undefined,absent:this.missing?.length?this.missing:undefined},
      (key,value)=>key==='auth'||key==='token'?undefined:value);
    if(!final&&this.latest?.includes('"gameover"'))db.prepare('DELETE FROM results WHERE match_id=?').run(id);
    if(final)this.finish(message);
    else this.show(message);
    // The map is saved with its result by now. Every later packet repeats the end.
    if(final&&id!==playback.id&&before?.map?.phase!=='gameover')void backup(db,'map');
    return 200;
  }
  /** This match does not expect the map of a packet. */
  private reject(map:Parameters<typeof mismatch>[1]) {
    if(map.phase==='gameover')return;
    const why=mismatch(this.id,map);
    this.wrong=why&&{...why,at:Date.now()};
    this.rejected=why?.text??'Ignored '+map.name+' / check map order, status and score';
  }
  /** Only a server that keeps the series counts maps. At the end of a map the two counts may briefly differ. */
  private compareSeries(map:Parameters<typeof serverSeries>[0]&{phase:string},side:Parameters<typeof serverSeries>[1],now:number) {
    const counted=map.phase==='gameover'?null:serverSeries(map,side),ours=counted?this.series:undefined;
    if(!counted||!ours||counted[0]===ours.wins1&&counted[1]===ours.wins2){this.disagree=undefined;return;}
    const text='CS2 counts the series '+counted.join('-')+', this match has '+ours.wins1+'-'+ours.wins2+'. Check the map results.';
    if(this.disagree?.text!==text)this.disagree={text,since:now};
  }
  /** Ends what the Director chose for a stage that is over, and when `began` for a break that is over. */
  private moveOn(place:Place,began:boolean) {
    const was=this.place;
    this.place=place;
    if(!this.program)return;
    const settled=was?settle(this.program,was,place):null,freed=began?release(settled??this.program):null;
    if(freed||settled)this.save(freed??settled!);
  }
}
