/** Where and how to reach OBS. `follow` is the match or station whose scenes it was switching with. */
export type Login={port:number;password:string;follow?:string};
/** Why there is no connection: OBS will be tried again, it turned the login down, or it never answered. */
export type Down='waiting'|'refused'|'failed';
type Answer={requestType:string;requestStatus:{result:boolean;comment?:string};responseData:unknown};
type Events={ready:()=>void;answer:(data:Answer)=>void;down:(why:Down)=>void};

const STORE='obs.connection';
export function savedLogin():Login|null {
  try {
    const v=JSON.parse(localStorage.getItem(STORE)||'null');
    return Number.isInteger(v?.port)&&typeof v.password==='string'?v:null;
  } catch {return null;}
}
export const saveLogin=(login:Login|null)=>login?localStorage.setItem(STORE,JSON.stringify(login)):localStorage.removeItem(STORE);

/** SHA-256 in base64. Browsers offer their own only on localhost or HTTPS, and a dock on another PC has neither. */
export function digest(text:string){
  const primes:number[]=[];
  for(let n=2;primes.length<64;n++)if(primes.every(p=>n%p))primes.push(n);
  const part=(x:number)=>((x-Math.floor(x))*2**32)|0;
  const k=primes.map(p=>part(Math.cbrt(p))),h=primes.slice(0,8).map(p=>part(Math.sqrt(p)));
  const bytes=new TextEncoder().encode(text),data=new Uint8Array(((bytes.length+8>>6)+1)*64),view=new DataView(data.buffer);
  data.set(bytes);data[bytes.length]=0x80;view.setUint32(data.length-4,bytes.length*8);
  const turn=(x:number,n:number)=>x>>>n|x<<32-n;
  for(let at=0;at<data.length;at+=64){
    const w=Array.from({length:16},(_,i)=>view.getInt32(at+i*4));
    for(let i=16;i<64;i++){
      const a=w[i-15],b=w[i-2];
      w[i]=w[i-16]+(turn(a,7)^turn(a,18)^a>>>3)+w[i-7]+(turn(b,17)^turn(b,19)^b>>>10)|0;
    }
    const s=[...h];
    for(let i=0;i<64;i++){
      const [a,b,c,d,e,f,g,last]=s;
      const one=last+(turn(e,6)^turn(e,11)^turn(e,25))+(e&f^~e&g)+k[i]+w[i]|0;
      const two=(turn(a,2)^turn(a,13)^turn(a,22))+(a&b^a&c^b&c)|0;
      s.splice(0,8,one+two|0,a,b,c,d+one|0,e,f,g);
    }
    s.forEach((v,i)=>{h[i]=h[i]+v|0;});
  }
  const out=new DataView(new ArrayBuffer(32));
  h.forEach((v,i)=>out.setInt32(i*4,v));
  return btoa(String.fromCharCode(...new Uint8Array(out.buffer)));
}

/** A connection to OBS (obs-websocket v5) that comes back after OBS was closed. With `patient` it also waits for an OBS
    that has not answered yet. The password only goes to OBS on this computer, and only as a hash. */
export function obsLink({port,password}:Login,patient:boolean,{ready,answer,down}:Events,pause=3000){
  let ws:WebSocket,timer:ReturnType<typeof setTimeout>|undefined,ended=false,sequence=0;
  function open(){
    const socket=ws=new WebSocket('ws://127.0.0.1:'+port);
    socket.onmessage=e=>{
      if(ended)return;
      const {op,d}=JSON.parse(e.data);
      if(op===0){
        const auth=d.authentication;
        socket.send(JSON.stringify({op:1,d:{rpcVersion:1,eventSubscriptions:0,
          authentication:auth?digest(digest(password+auth.salt)+auth.challenge):undefined}}));
      }
      if(op===2){patient=true;ready();}
      if(op===7)answer(d);
    };
    socket.onclose=e=>{
      if(ended)return;
      // Wrong password, unknown version, or removed by hand in OBS. Trying again would not help.
      if([4009,4010,4011].includes(e.code)){ended=true;down('refused');}
      else if(patient){down('waiting');timer=setTimeout(open,pause);}
      else {ended=true;down('failed');}
    };
  }
  open();
  return {
    request(requestType:string,requestData:Record<string,unknown>={}){
      if(ws.readyState===1)ws.send(JSON.stringify({op:6,d:{requestId:String(++sequence),requestType,requestData}}));
    },
    close(){ended=true;clearTimeout(timer);ws.close(1000);},
  };
}
