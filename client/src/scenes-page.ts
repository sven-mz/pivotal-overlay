import {radarNames,radarLabel} from './components/overlay/radarTheme';
// Script for scenes.html: a menu of every broadcast scene with a live preview.
import {retired,samples,scenes} from './director/program';

const labels:Record<string,string>={...scenes,...samples,normal:'Live HUD',vetoLive:'Map veto, in progress'};
const groups:[string,string[]][]=[
  ['In game',['normal','clutch','1v5','duel','scoreboard','playerCard','economy','economyForce','simulation']],
  ['Round moments',['round','roundCtElimination','roundTime','roundExploded','roundTElimination','clutchWin','ace','roundMvp']],
  ['Notes in the HUD',['timeout','technical','disconnect','half','overtime']],
  ['Before the match',['starting','teams','vetoLive','veto','loading']],
  ['Breaks',['break','history','killMap','replay','issues']],
  ['After the match',['results','mvp','champion','end']],
  ['Partners',['sponsor']],
];
const listed=new Set(groups.flatMap(([,keys])=>keys));
// "game" is the live HUD. Scenes added later show up here until they get a group.
const rest=Object.keys(scenes).filter(key=>key!=='game'&&!retired.some(r=>r===key)&&!listed.has(key));
if(rest.length)groups.push(['More',rest]);
const order=groups.flatMap(([,keys])=>keys);
const paths:Record<string,string>={starting:'starting?seconds=600',break:'break?seconds=300',vetoLive:'veto?step=3'};

const get=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const nav=document.querySelector('nav')!;
const links=new Map<string,HTMLAnchorElement>();
for(const [name,keys] of groups){
  const heading=document.createElement('h2');
  heading.textContent=name;
  nav.append(heading);
  for(const key of keys){
    const link=document.createElement('a');
    link.href='#'+key;
    link.textContent=labels[key];
    links.set(key,link);
    nav.append(link);
  }
}

const picker=get<HTMLSelectElement>('map');
for(const name of radarNames) picker.add(new Option(radarLabel(name), name));
const selectedMap = new URLSearchParams(location.search).get('map');
picker.value = selectedMap && radarNames.includes(selectedMap) ? selectedMap : 'de_mirage';
picker.onchange=()=>{
  history.replaceState(null,'','?map='+picker.value+location.hash);
  show();
};
let hud=1;
const current=()=>{const key=location.hash.slice(1);return links.has(key)?key:order[0];};
function show(){
  const key=current();
  picker.hidden=key!=='simulation';
  const url='/preview/'+hud+'/'+(paths[key]||key)+(picker.hidden?'':'?map='+picker.value);
  for(const [name,link] of links){
    if(name===key)link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  links.get(key)!.scrollIntoView({block:'nearest'});
  get('title').textContent=labels[key];
  get<HTMLAnchorElement>('open').href=url;
  // replace() keeps the frame out of the back button history.
  get<HTMLIFrameElement>('frame').contentWindow!.location.replace(url);
}
const step=(by:number)=>{location.hash=order[(order.indexOf(current())+by+order.length)%order.length];};
get('prev').onclick=()=>step(-1);
get('next').onclick=()=>step(1);
addEventListener('keydown',e=>{
  if(e.target===picker||e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();step(e.key==='ArrowLeft'?-1:1);}
});
addEventListener('hashchange',show);

try{
  const huds=await fetch('/api/huds').then(r=>r.json()) as {id:number}[];
  hud=huds[0]?.id??1;
}catch{ /* The preview itself reports an unreachable server. */ }
show();
