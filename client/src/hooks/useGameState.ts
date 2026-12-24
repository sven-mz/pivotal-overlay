import {useKillFeed} from './useKillFeed';
import {flashReader} from './flash';
import {defaults, localGame, localProgram, type Program} from '../director/program';
import { useEffect, useState, useRef, useCallback } from 'react';
import type { CS2GameState } from '../types/gamestate';
import { WS_URL } from '../config';

export function useGameState(matchId?: string,role='director',follows=false) {
  const {kills,ingest}=useKillFeed();
  const ref=useRef<WebSocket|null>(null);
  const [revision,update]=useState(0);
  const report=useCallback((sponsor:number,seconds:number)=>{
    if(ref.current?.readyState===WebSocket.OPEN) ref.current.send(JSON.stringify({sponsor,seconds}));
  },[]);
  const [control,setControl] = useState<{id:string; program:Program}>();
  const [snapshot, setSnapshot] = useState<{id:string, data:CS2GameState} | null>(null);
  const [connectedId, setConnectedId] = useState<string>();

  useEffect(() => {
    if (!matchId) return;
    const url = new URL(WS_URL);
    url.searchParams.set('matchId', matchId);
    url.searchParams.set('role',role);
    if (follows) url.searchParams.set('follows','1');
    let socket: WebSocket;
    let timer: number | undefined;
    let disposed = false, before = false;
    const readFlash=flashReader();
    function connect() {
      socket = new WebSocket(url);
      ref.current=socket;
      socket.onopen = () => {
        if (disposed || !matchId) return;
        // Teams and maps may have changed while the connection was gone.
        if (before) update(n=>n+1);
        before = true;
        setControl({id:matchId,program:defaults});
        setSnapshot(null);
        ingest(null);
        setConnectedId(matchId);
      };
      socket.onmessage = event => {
        if (disposed || !matchId) return;
        try {
          const data = JSON.parse(event.data);
          if(data.refresh || data.reset) update(n=>n+1);
          if(data.reset) {setSnapshot(null);ingest(null);}
          if(data.refresh) return;
          if (data.director) setControl({id:matchId,program:localProgram(data.director,data.sent,Date.now())});
          else if(!data.reset) {
            // Server times become local times, so scenes last as long on a computer whose clock is off.
            localGame(data,data.sent,Date.now());
            readFlash(data,Date.now());
            setSnapshot({id:matchId,data});
            if(role!=='director') ingest(data);
          }
        } catch (error) {
          console.error('Invalid game state', error);
        }
      };
      socket.onclose = event => {
        if (disposed) return;
        setConnectedId(undefined);
        if (event.code !== 1008) timer = window.setTimeout(connect, 3000);
      };
    }
    connect();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      socket.close();
    };
  }, [matchId,role,ingest,follows]);

  return { kills,revision,report,program:control && control.id===matchId ? control.program : defaults, gameState: snapshot && snapshot.id === matchId ? snapshot.data : null, isConnected:!!matchId && connectedId===matchId };
}
