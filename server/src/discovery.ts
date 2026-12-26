import { randomBytes } from 'node:crypto';
import dgram from 'node:dgram';
import os from 'node:os';

/* How the app on a station finds the main PC. The station asks the whole network, and every main PC that lets others in answers it.
   A plain broadcast, because mDNS needs a library and shares its port with Windows itself. The answer to a question also passes the
   Windows firewall of the station without a rule. The desktop app uses this file without a server, so it must not open the database. */

const PORT = 47624, QUESTION = 'pivotal-overlay: who is there?';
/** `server` is its address, `name` the one of the PC. Nobody has proven anything yet: only the code pairs a station. */
export type MainPc = {name:string;server:string};

/** Answers stations that look for a main PC. Everybody in the network can read this, so it holds only the name and the port of this PC. */
export function answerSearches(port:number,at=PORT) {
  const socket = dgram.createSocket({type:'udp4',reuseAddr:true}), id = randomBytes(8).toString('hex');
  const answer = JSON.stringify({pivotal:id,name:os.hostname(),port});
  // Without this the address can still be typed in.
  socket.on('error',error=>{console.warn('Stations cannot find this PC on their own:',error.message);socket.close();});
  socket.on('message',(message,from)=>{if (message.toString()===QUESTION) socket.send(answer,from.port,from.address,()=>{});});
  socket.bind(at);
  // It must not keep a server alive that is closed.
  return socket.unref();
}

/** The broadcast address of every network this PC is in. 255.255.255.255 would only reach one of them on Windows. */
export const broadcasts = (nets=os.networkInterfaces()) => Object.values(nets).flatMap(list=>list??[]).filter(a=>a.family==='IPv4'&&!a.internal)
  .map(a=>{const mask = a.netmask.split('.');return a.address.split('.').map((n,i)=>Number(n)|(~Number(mask[i])&255)).join('.');});

function read(message:Buffer,address:string):(MainPc&{id:string})|undefined {
  try {
    const {pivotal,name,port} = JSON.parse(message.toString());
    if (typeof pivotal!=='string'||typeof name!=='string'||!Number.isInteger(port)||port<1||port>65535) return undefined;
    return {id:pivotal,name:name.replace(/\p{C}/gu,'').slice(0,64)||address,server:address+':'+port};
  } catch {return undefined;}
}
/** The main PCs in the network that answer within a second. */
export function searchMainPcs({wait=1000,to=broadcasts(),at=PORT}={}):Promise<MainPc[]> {
  return new Promise(done=>{
    const socket = dgram.createSocket('udp4'), found = new Map<string,MainPc>();
    const end = () => {clearTimeout(again);clearTimeout(timer);socket.close();done([...found.values()].sort((a,b)=>a.name.localeCompare(b.name)));};
    // A network that is just going away is no reason to leave out the others.
    const ask = () => {for (const address of to) socket.send(QUESTION,at,address,()=>{});};
    // Packets can get lost, so it asks twice.
    const again = setTimeout(ask,wait/3), timer = setTimeout(end,wait);
    socket.on('error',end);
    socket.on('message',(message,from)=>{
      const {id,...pc} = read(message,from.address)??{};
      // A PC with several networks answers in each of them.
      if (id&&!found.has(id)) found.set(id,pc as MainPc);
    });
    socket.bind(0,()=>{socket.setBroadcast(true);ask();});
  });
}
