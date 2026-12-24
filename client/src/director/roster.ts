type Entry={steam_id:string|null;team_id?:number;nickname:string;camera_url?:string};
type Live={name:string;team:string;steamid?:string};

// An unverified name match can supply a still image only. Never persist it.
export function matchPortraits<T extends Entry>(profiles:T[],live:Record<string,Live>|undefined,firstSide:string,first:number,second:number){
  if(!live||!first||!second||first===second)return profiles;
  const known=new Set(profiles.map(p=>p.steam_id).filter(Boolean));
  const entries=Object.entries(live);
  return profiles.map(p=>{
    if(p.steam_id || !p.nickname || !p.team_id)return p;
    const name=p.nickname.trim().toLowerCase();
    const matches=entries.filter(([,v])=>
      (v.team==='CT'||v.team==='T') && (v.team===firstSide?first:second)===p.team_id &&
      v.name?.trim().toLowerCase()===name);
    if(matches.length!==1||profiles.some(q=>q!==p&&q.team_id===p.team_id&&q.nickname?.trim().toLowerCase()===name))return p;
    const [key,v]=matches[0];
    const id=v.steamid||key;
    return known.has(id)?p:{...p,steam_id:id,camera_url:undefined};
  });
}
