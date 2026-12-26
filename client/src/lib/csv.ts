/** Saves what is behind a link. Without a name the server gives one. */
export function save(url:string,name=''){
  const a=document.createElement('a');
  a.href=url;a.download=name;a.click();
}
export function download(name:string,data:string,type:string){
  const url=URL.createObjectURL(new Blob([data],{type}));
  save(url,name);
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
/** Spreadsheets must not run text as a formula. */
export function cell(v:unknown){
  const text=String(v??'');
  return '"'+(/^[\s=+@-]/.test(text)?"'":'')+text.replaceAll('"','""')+'"';
}
/** For Excel and similar: long numbers such as Steam IDs stay text, otherwise their last digits are lost. */
export function toCsv(rows:unknown[][]){
  return '\ufeff'+rows.map(r=>r.map(v=>/^\d{12,}$/.test(String(v))?'"=""'+v+'"""':cell(v)).join(';')).join('\r\n');
}

/** Excel saves CSV in the local Windows encoding unless told otherwise. */
export function decode(data:ArrayBuffer){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(data);}
  catch{return new TextDecoder('windows-1252').decode(data);}
}
/** Comma, semicolon or tab, whichever the first line uses most. */
export function parseCsv(source:string):string[][]{
  const text=source.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n'),first=text.split('\n',1)[0];
  const split=[';',',','\t'].reduce((a,b)=>first.split(b).length>first.split(a).length?b:a);
  const rows:string[][]=[[]];
  let value='',quoted=false;
  const push=()=>{rows[rows.length-1].push(value.trim().replace(/^="(.*)"$/,'$1').replace(/^'(?=[=+@-])/,''));value='';};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c!=='"')value+=c;
      else if(text[i+1]==='"'){value+='"';i++;}
      else quoted=false;
    }else if(c==='"'&&!value.trim())quoted=true;
    else if(c===split)push();
    else if(c==='\n'){push();rows.push([]);}
    else value+=c;
  }
  push();
  return rows.filter(r=>r.some(Boolean));
}

export type Parsed={rows:Record<string,unknown>[];errors:string[]};
/** Reads the table by its column titles. The order does not matter and unknown columns are ignored. */
function records(table:string[][],names:Record<string,string[]>,required:string[]){
  const head=(table[0]??[]).map(s=>s.toLowerCase().replace(/[^a-z0-9]/g,''));
  const at=Object.fromEntries(Object.entries(names).map(([key,titles])=>[key,head.findIndex(h=>titles.includes(h))]));
  const missing=required.some(key=>at[key]<0);
  return {missing,rows:missing?[]:table.slice(1).map((r,i)=>({line:i+2,get:(key:string)=>r[at[key]]??''}))};
}
export function playerRows(table:string[][],teams:{id:number;name:string;short_name:string}[]):Parsed{
  const {missing,rows}=records(table,{nickname:['nickname','username','nick','spielername'],first_name:['firstname','vorname'],last_name:['lastname','nachname'],
    steam_id:['steamid','steamid64','steam'],country:['country','countryiso','land'],team:['team','teamname'],coach:['coach','iscoach','trainer']},['nickname']);
  if(missing)return {rows:[],errors:['The first line needs a column named Nickname.']};
  const errors:string[]=[],list:Parsed['rows']=[],seen=new Set<string>();
  for(const {line,get} of rows){
    const wrong=(text:string)=>errors.push('Entry '+(line-1)+': '+text);
    const nickname=get('nickname'),steam_id=get('steam_id'),name=get('team').toLowerCase();
    // Full names first, because a short name can belong to several teams.
    const exact=teams.filter(t=>t.name.toLowerCase()===name);
    const found=exact.length?exact:teams.filter(t=>t.short_name.toLowerCase()===name);
    if(!nickname)wrong('the nickname is missing');
    else if(steam_id&&!/^765611\d{11}$/.test(steam_id))wrong(/e\+/i.test(steam_id)?'the spreadsheet has shortened the Steam ID. Format that column as text and enter the ID again':'Steam ID '+steam_id+' needs 17 digits starting with 765611');
    else if(steam_id&&seen.has(steam_id))wrong('Steam ID '+steam_id+' appears twice');
    else if(!steam_id&&seen.has(nickname.toLowerCase()+'\n'+name))wrong(nickname+' appears twice')
    else if(name&&found.length!==1)wrong(found.length?'several teams are called '+get('team'):'there is no team called '+get('team'));
    else{
      seen.add(steam_id||nickname.toLowerCase()+'\n'+name);
      list.push({nickname,steam_id,first_name:get('first_name'),last_name:get('last_name'),country:get('country'),team_id:name?found[0].id:null,
        ...(get('coach')&&{is_coach:/^(1|x|yes|true|ja|wahr|coach)$/i.test(get('coach'))})});
    }
  }
  return {rows:list,errors};
}
export function teamRows(table:string[][]):Parsed{
  const {missing,rows}=records(table,{name:['name','teamname','team'],short_name:['shortname','short','krzel','kuerzel']},['name','short_name']);
  if(missing)return {rows:[],errors:['The first line needs the columns Name and Short name.']};
  const errors:string[]=[],list:Parsed['rows']=[],seen=new Set<string>();
  for(const {line,get} of rows){
    const key=get('name').toLowerCase();
    if(key&&seen.has(key))errors.push('Entry '+(line-1)+': '+get('name')+' appears twice');
    else if(!get('name')||!get('short_name'))errors.push('Entry '+(line-1)+': name or short name is missing');
    else{seen.add(key);list.push({name:get('name'),short_name:get('short_name')});}
  }
  return {rows:list,errors};
}
