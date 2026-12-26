import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {seat} from './cs2';
import db from './database/schema';
import {applyMap,validMap} from './matchEngine';
import {addMap,copyMaps,copyMatch,playedRounds,removeCopy,rewind,standing,type GameMap,type Round,type Standing} from './playbackMatch';
import {forget,record} from './production';
import {playback,readRecording,recordingsDir} from './recorder';
import {rehearsal,rehearsalPackets} from './rehearsal';

type Body=Record<string,unknown>;
type Packet={t:number;body:Body};
/** Where playback can start: the buy time of a round or the first packet of a map. */
type Start=Standing&{t:number;map:string;round:number;warmup:boolean;score:[number,number]};
export type Tools={
  /** Takes a packet like one from CS2. `at` is its time in the recording. */
  receive:(id:string,body:Body,at:number)=>unknown;
  /** Forgets the game data of the match and tells every window to start over. */
  clear:(id:string)=>void;
  /** The match is gone. With `again` another one takes its place, so its windows connect again. */
  close:(id:string,again?:boolean)=>void;
  /** How many Director windows have the match open. */
  windows:(id:string)=>number};
export type Command={paused?:boolean;speed?:number;/** A place in the list of rounds. */round?:number};

const id=playback.id;
const pause=(ms:number)=>new Promise<void>(next=>setTimeout(next,ms));

/** One recording on its way through the Director. */
export class PlaybackSession {
  /** Tells this rehearsal from the ones before and after it. */
  readonly key=randomUUID();
  loading=true;
  error?:string;
  private stopped=false;
  private duration=0;
  private starts:Start[]=[];
  private rounds:Round[]=[];
  /** Position in the recording at the time `since`. */
  private at=0;
  private since=0;
  private paused=false;
  private ended=false;
  private speed=1;
  /** Counts the jumps. Whatever still plays from before the last one ends. */
  private run=0;
  constructor(private readonly file:string,private readonly source:string,private readonly tools:Tools) {void this.load();}

  private get position() {return Math.min(this.duration,this.paused||this.ended?this.at:this.at+(Date.now()-this.since)*this.speed);}
  get view() {
    return {state:this.error?'failed':this.loading?'loading':'ready',key:this.key,windows:this.tools.windows(id),error:this.error,file:this.file,invented:this.file===rehearsal,
      position:this.position,duration:this.duration,paused:this.paused,ended:this.ended,speed:this.speed,
      rounds:this.loading?[]:this.starts.map(({t,map,round,warmup,score})=>({t,map,round,warmup,score}))};
  }
  /** Another one takes over, or none. */
  stop() {this.stopped=true;}

  private packets(from=0) {return this.file===rehearsal?rehearsalPackets(from):readRecording(path.join(recordingsDir,this.file),from);}
  private async load() {
    try{
      await this.scan(true);
      if(!this.stopped&&!this.starts.length)await this.scan(false);
      if(this.stopped)return;
      if(!this.starts.length)throw Error('There is no game in this recording.');
      this.rounds=playedRounds();
      this.loading=false;
      this.start(0);
    }catch(error){this.fail(error);}
  }
  private fail(error:unknown) {
    if(this.stopped)return;
    console.error('Playback',this.file,error);
    this.run++;this.loading=false;this.paused=true;playback.file=null;
    this.error='The recording cannot be played: '+(error instanceof Error?error.message:'unknown error');
    removeCopy();this.tools.close(id);
  }

  /** Goes through the whole recording once, without showing it, and notes how the match stands at the start of every round. */
  private async scan(veto:boolean) {
    copyMatch(this.source);
    forget(id);
    this.starts=[];
    let ready=false;
    const seen=new Set<string>();
    const take=({t,body}:Packet)=>{
      this.duration=t;
      const map=body.map as GameMap,round=body.round as {phase?:string}|undefined;
      if(!map||!validMap(map))return;
      if(veto&&!ready&&!(ready=this.file===rehearsal||copyMaps(this.source,map.name)))return;
      if(!veto&&map.phase!=='warmup'&&map.phase!=='gameover'&&!seen.has(map.name))addMap(map,body.allplayers);
      if(!veto&&map.phase!=='warmup')seen.add(map.name);
      const side=applyMap(id,map,round?.phase);
      if(!side)return;
      record(id,{...body,team1Side:side,allplayers:seat(id,body as Parameters<typeof seat>[1]).allplayers} as unknown as Parameters<typeof record>[1],undefined,t);
      const warmup=map.phase==='warmup',key=map.name+'/'+(warmup?'warmup':map.round);
      if(map.phase==='gameover'||this.starts.some(v=>v.map+'/'+(v.warmup?'warmup':v.round)===key))return;
      if(!warmup&&round?.phase!=='freezetime'&&this.starts.some(v=>v.map===map.name&&!v.warmup))return;
      const {ct,t:tt}={ct:map.team_ct.score,t:map.team_t.score};
      this.starts.push({t,map:map.name,round:map.round,warmup,score:side==='CT'?[ct,tt]:[tt,ct],...standing()});
    };
    // In groups, so a long recording does not write to the disk for every packet and other matches keep running.
    let group:Packet[]=[];
    const flush=db.transaction(()=>{for(const p of group)take(p);group=[];});
    for await(const p of this.packets()){
      if(this.stopped)return;
      if(group.push(p)>=50){flush();await new Promise(next=>setImmediate(next));}
    }
    if(!this.stopped)flush();
  }

  /** Plays from the start of a round. */
  private start(index:number) {
    const from=this.starts[index];
    rewind(from,this.rounds);
    this.tools.clear(id);
    this.at=from.t;this.since=Date.now();this.ended=false;this.run++;
    this.play(from.t,this.run).catch(error=>this.fail(error));
  }
  private async play(from:number,run:number) {
    const active=()=>!this.stopped&&this.run===run;
    let last:Packet|undefined,sent=0;
    const send=()=>{if(last){this.tools.receive(id,last.body,last.t);sent=Date.now();}};
    /** CS2 repeats its state every second, also in a pause. A recording leaves that out. */
    const beat=()=>{
      if(!active())return;
      if(Date.now()-sent>=1000)send();
    };
    for await(const p of this.packets(from)){
      if(!active())return;
      // Reading up to a late round takes a moment, which must not be skipped.
      if(!last)this.since=Date.now();
      else while(active()){
        const left=p.t-this.position;
        if(left<=0)break;
        await pause(this.paused?100:Math.min(100,left/this.speed));
        beat();
      }
      if(!active())return;
      last=p;send();
    }
    if(!active())return;
    this.at=this.duration;this.ended=this.paused=true;
    while(active()){await pause(200);if(active())beat();}
  }

  /** Does what the Director asks. False when a value cannot be right. */
  command({paused,speed,round}:Command) {
    if((paused!==undefined&&typeof paused!=='boolean')||(speed!==undefined&&![1,2,4].includes(speed))||
      (round!==undefined&&!this.starts[Number.isInteger(round)?round:-1]))return false;
    this.at=this.position;this.since=Date.now();
    if(speed!==undefined)this.speed=speed;
    if(paused!==undefined)this.paused=paused;
    if(round!==undefined){
      // A jump after the end plays on, like one in the middle.
      if(this.ended&&paused===undefined)this.paused=false;
      this.start(round);
    }
    // Play at the end starts over.
    else if(this.ended){
      if(paused===false)this.start(0);
      else this.paused=true;
    }
    return true;
  }
}
