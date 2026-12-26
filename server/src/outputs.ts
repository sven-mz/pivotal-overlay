import type {IncomingMessage,Server} from 'node:http';
import {WebSocket,WebSocketServer} from 'ws';
import db from './database/schema';
import {matchExists} from './database/matches';
import {playback} from './recorder';

type Client={match:string;role:string|null;/** On the fixed OBS link, which goes from match to match on its own. */follows:boolean};
type Options={
  /** An address of its own. Without one, `attach` puts the connections on a server. */
  address?:{host:string;port:number};
  trusted:(headers:IncomingMessage['headers'])=>boolean;
  /** What a new window needs first. */
  welcome:(match:string)=>string[]};

/** Every window that shows a match: OBS outputs, HUDs and Directors. */
class Outputs {
  private readonly clients=new Map<WebSocket,Client>();
  /** When a sponsor was last counted, by match and sponsor. */
  private readonly impressions=new Map<string,number>();
  private options!:Options;
  wss!:WebSocketServer;

  open(options:Options) {
    this.options=options;
    this.wss=new WebSocketServer({maxPayload:1024,...options.address??{noServer:true}});
    this.wss.on('connection',(ws,request)=>this.connect(ws,request));
  }
  attach(http:Server) {
    http.on('upgrade',(request,socket,head)=>{
      if(request.url?.split('?')[0]!=='/feed'){socket.destroy();return;}
      this.wss.handleUpgrade(request,socket,head,ws=>this.wss.emit('connection',ws,request));
    });
  }

  private connect(ws:WebSocket,request:IncomingMessage) {
    ws.on('error',()=>ws.terminate());
    const query=new URLSearchParams(request.url?.split('?')[1]),match=query.get('matchId'),role=query.get('role');
    if(!match||!matchExists(match)||!this.options.trusted(request.headers)){ws.close(1008,'Invalid match or origin');return;}
    this.clients.set(ws,{match,role,follows:role==='output'&&query.has('follows')});
    ws.on('close',()=>this.clients.delete(ws));
    if(role==='output'&&match!==playback.id)ws.on('message',raw=>{try{this.countSponsor(match,JSON.parse(raw.toString()));}catch{/* Not from one of our outputs. */}});
    for(const message of this.options.welcome(match))ws.send(message);
  }
  /** An output tells how long it showed a sponsor. */
  private countSponsor(match:string,{sponsor,seconds}:{sponsor:number;seconds:number}) {
    if(!Number.isSafeInteger(sponsor)||!Number.isInteger(seconds)||seconds<0||seconds>30)return;
    const key=match+'/'+sponsor;
    if(Date.now()-(this.impressions.get(key)||0)<900)return;
    if(!db.prepare('SELECT 1 FROM assignments a JOIN matches m ON m.tournament_id=a.tournament_id WHERE m.id=? AND sponsor_id=?').get(match,sponsor))return;
    this.impressions.set(key,Date.now());
    db.prepare(`INSERT INTO exposures VALUES (?,?,?,?) ON CONFLICT(match_id,sponsor_id) DO UPDATE SET
      impressions=impressions+excluded.impressions,seconds=seconds+excluded.seconds`).run(match,sponsor,seconds===0?1:0,seconds);
  }

  send(match:string,message:string) {
    for(const [ws,client] of this.clients)if(client.match===match&&ws.readyState===WebSocket.OPEN)ws.send(message);
  }
  /** Something else than game data changed, so every window with a role loads it again. */
  refresh() {
    for(const [ws,{match,role}] of this.clients)
      if(!matchExists(match))ws.close(1008,'Match deleted');
      else if(role&&ws.readyState===WebSocket.OPEN)ws.send('{"refresh":true}');
  }
  /** The match is gone. With `again` another one takes its place, so its windows connect again. */
  close(match:string,again=false) {
    for(const [ws,client] of this.clients)if(client.match===match)ws.close(again?1012:1008,again?'Match replaced':'Match deleted');
  }

  get size() {return this.clients.size;}
  /** The windows of a match with a role. */
  count(match:string,role:string) {return [...this.clients.values()].filter(c=>c.match===match&&c.role===role).length;}
  /** The outputs on the fixed OBS link, whatever match they show now. */
  get following() {return [...this.clients.values()].filter(c=>c.follows).length;}
}
export const outputs=new Outputs();
