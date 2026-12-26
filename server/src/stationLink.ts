import {randomBytes} from 'node:crypto';

type Names=Record<number,string>;
type Status={version:string;cs2:boolean;obs:boolean;restart:boolean;problem?:string};
type Job={id:string;port:number;names:Names;finish:(error?:string)=>void};
const OFFLINE=6000,ANSWER=10000;

/** What one station sends: game data from its CS2, and the calls of the app on its PC. The app asks once a second, so everything it should do waits here. */
export class StationLink {
  private static readonly links=new Map<number,StationLink>();
  /** The same object for as long as the server runs, so no job overtakes another. */
  static of(station:number) {
    let link=this.links.get(station);
    if(!link)this.links.set(station,link=new StationLink());
    return link;
  }

  private status?:Status;
  private heardAt=0;
  private gameAt?:number;
  private job?:Job;
  private last:Promise<void>=Promise.resolve();
  private waiting=0;
  private constructor() {}

  get online() {return Date.now()-this.heardAt<OFFLINE;}
  /** Milliseconds since its CS2 sent something, also from the menu. */
  get gameAge() {return this.gameAt===undefined?null:Date.now()-this.gameAt;}
  gameArrived() {this.gameAt=Date.now();}
  /** Whether more keys are on their way. They replace whatever CS2 has there. */
  get busy() {return this.waiting>0;}
  /** How the PC of the station is, for the Stations page. */
  get view() {return {online:this.online,...this.status??{version:'',cs2:false,obs:false,restart:false}};}

  /** The app asked: how it is, which job it did, and with that what it should do next. */
  poll(status:Status,done?:{id?:unknown;error?:unknown}) {
    this.status=status;this.heardAt=Date.now();
    if(this.job&&done?.id===this.job.id)this.job.finish(typeof done.error==='string'?done.error:undefined);
    return this.job&&{id:this.job.id,port:this.job.port,names:this.job.names};
  }

  /** Sets the number keys in the CS2 of the station, one job after the other. Without names it gets its normal keys. */
  setKeys(name:string,port:number,names:Names):Promise<void> {
    this.waiting++;
    return this.last=this.last.catch(()=>{}).then(()=>this.run(name,port,names)).finally(()=>{this.waiting--;});
  }
  private run(name:string,port:number,names:Names) {
    return new Promise<void>((resolve,reject)=>{
      if(!this.online){reject(Error('The app on '+name+' is not connected.'));return;}
      const timer=setTimeout(()=>finish('The app on '+name+' did not answer.'),ANSWER);
      const finish=(error?:string)=>{clearTimeout(timer);this.job=undefined;if(error)reject(Error(error));else resolve();};
      // The app remembers the last job it did, also when this server starts again.
      this.job={id:randomBytes(8).toString('hex'),port,names,finish};
    });
  }

  /** Another app is paired, or none any more. */
  disconnect() {
    this.status=undefined;this.heardAt=0;
    this.job?.finish('The station was disconnected.');
  }
}
