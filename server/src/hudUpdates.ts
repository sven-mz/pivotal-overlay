import fs from 'node:fs';
import path from 'node:path';
import {dataDir,hudsDir,ownHuds} from './paths';
import {contentOf} from './sameFiles';
import {keptHuds,move} from './swap';

/* The template to copy and its guide come with the program, and a data folder gets a copy of its own. After an update of the program the copy
   is old. It is only replaced when somebody asks for it, because people try things out in there. */
/** What the first versions brought, before a data folder kept a note about it. */
const FIRST:Record<string,string> = {
  'README.md':'c22fa5abab021a839e4195334afde807fb40a0e065ef939e62dc910657320dec',
  starter:'dd94afaae001e89a10fe1233cffab0532295da214a17535dd0e3e64e8b941691',
};
type Places = {own:string;huds:string;/** The content of what was put there, by name. */ note:string;kept:()=>string;first:Record<string,string>};
/** Undefined where the program uses its own folder, or one that the user has chosen. */
const standard:Places|undefined = dataDir&&!process.env.HUDS_DIR ? {own:ownHuds,huds:hudsDir,note:path.join(dataDir,'huds.json'),kept:keptHuds,first:FIRST} : undefined;

const names = (own:string) => fs.readdirSync(own).filter(name=>!name.startsWith('.'));
function read(note:string):Record<string,string> {try {return JSON.parse(fs.readFileSync(note,'utf8'));} catch {return {};}}
/** Remembers which of them are the ones of this version. */
function remember({own,huds,note}:Places) {
  const old = read(note), now = {...old};
  for (const name of names(own)) {
    const mine = path.join(huds,name), content = contentOf(path.join(own,name));
    if (fs.existsSync(mine)&&contentOf(mine)===content) now[name] = content;
  }
  if (JSON.stringify(now)!==JSON.stringify(old)) fs.writeFileSync(note,JSON.stringify(now,null,2)+'\n');
}

/** A new data folder starts with the template to copy and its guide. */
export function seedHuds(places=standard) {
  if (!places) return;
  if (!fs.existsSync(places.huds)) fs.cpSync(places.own,places.huds,{recursive:true});
  try {remember(places);} catch (e) {console.warn('The version of the HUD template could not be saved:',(e as Error).message);}
}
/** What this version of the program has newer. `changed` is set where the user made changes. What was deleted stays away. */
export function outdatedHuds(places=standard):{name:string;changed:boolean}[] {
  if (!places) return [];
  const {own,huds,note,first} = places, seeded = read(note);
  return names(own).flatMap(name=>{
    const mine = path.join(huds,name);
    if (!fs.existsSync(mine)) return [];
    const newest = contentOf(path.join(own,name)), here = contentOf(mine), before = seeded[name] ?? first[name];
    // With the newest one as its origin there is nothing newer, whatever was changed in it.
    return here===newest||before===newest ? [] : [{name,changed:here!==before&&here!==first[name]}];
  });
}
/** Replaces what is outdated. The old version is always kept next to the backups. Returns where. */
export function updateHuds(places=standard) {
  if (!places) return undefined;
  const {own,huds} = places, list = outdatedHuds(places), kept = places.kept(), part = (name:string) => path.join(huds,'.'+name+'.part');
  try {
    // Everything is copied before anything is replaced, so a full disk changes nothing.
    for (const {name} of list) {
      fs.rmSync(part(name),{recursive:true,force:true});
      fs.cpSync(path.join(own,name),part(name),{recursive:true});
    }
    for (const {name} of list) {
      const mine = path.join(huds,name), old = path.join(kept,name);
      move(mine,old);
      try {move(part(name),mine);} catch (e) {move(old,mine);throw e;}
    }
  } finally {for (const {name} of list) fs.rmSync(part(name),{recursive:true,force:true});}
  remember(places);
  return kept;
}
