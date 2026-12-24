import type Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { isImage } from './uploads';

/** One folder per HUD template. The folder name is its slug. */
export const hudsDir = path.resolve(process.env.HUDS_DIR || path.join(__dirname, '../../../huds'));

type Value = string|number|boolean;
type Input = {type:string;name:string;label:string;value:Value;values?:{name:string;label:string}[]};
export type Group = {name:string;label:string;inputs:Input[]};
type Config = Record<string,Record<string,Value>>;
type Place = Record<string,number>|null;
export type Manifest = {version:string;author:string;scenes:string[];radar:Place;killfeed:Place;panel:Group[]};
type Template = {slug:string;name:string;settings:Record<string,string>;manifest:Manifest};

const blank:Record<string,Value> = {text:'',image:'',color:'#ffffff',number:0,checkbox:false,select:''};
const isObject = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const isName = (v:unknown):v is string => typeof v==='string' && /^[a-z]\w{0,63}$/i.test(v);
const text = (v:unknown,fallback:string) => typeof v==='string' && v.trim() ? v.trim().slice(0,100) : fallback;

function fits({type,values}:Pick<Input,'type'|'values'>,v:unknown):v is Value {
  if (type==='checkbox') return typeof v==='boolean';
  if (type==='number') return typeof v==='number' && Number.isFinite(v);
  if (typeof v!=='string' || v.length>2000) return false;
  if (type==='color') return /^#[0-9a-f]{6}$/i.test(v);
  if (type==='image') return v==='' || isImage(v);
  return type!=='select' || !!values?.some(o=>o.name===v);
}

function readPanel(raw:unknown):Group[] {
  if (!Array.isArray(raw)) throw Error('panel.json must be a list of groups');
  return raw.map(group=>{
    if (!isObject(group) || !isName(group.name) || !Array.isArray(group.inputs)) throw Error('panel.json: every group needs a name and inputs');
    const inputs = group.inputs.map((input:unknown):Input=>{
      if (!isObject(input) || !isName(input.name)) throw Error('panel.json: every input in '+group.name+' needs a name of letters, digits and _');
      const where = 'panel.json: '+group.name+'.'+input.name, type = String(input.type);
      if (!Object.keys(blank).includes(type)) throw Error(where+' has the unknown type '+type);
      const values = type==='select' && Array.isArray(input.values)
        ? input.values.filter(isObject).map(o=>({name:String(o.name),label:text(o.label,String(o.name))})) : undefined;
      if (type==='select' && !values?.length) throw Error(where+' needs values');
      const value = input.value ?? (values ? values[0].name : blank[type]);
      if (!fits({type,values},value)) throw Error(where+' has a default value that does not fit its type');
      return {type,name:input.name,label:text(input.label,input.name),value,...(values && {values})};
    });
    return {name:group.name,label:text(group.label,group.name),inputs};
  });
}

/** Where PivotalOverlay draws its own radar or kill feed for the template, in pixels of 1920 by 1080. */
function place(raw:unknown,key:string,fallback:Record<string,number>):Place {
  if (!raw) return null;
  const given = raw===true ? {} : raw;
  if (!isObject(given)) throw Error('hud.json: '+key+' must be true or a position');
  return Object.fromEntries(Object.entries(fallback).map(([k,v])=>{
    const n = given[k] ?? v;
    if (typeof n!=='number' || !Number.isFinite(n)) throw Error('hud.json: '+key+'.'+k+' must be a number');
    return [k,n];
  }));
}

function read(slug:string):Template {
  const dir = path.join(hudsDir,slug);
  const json = (file:string):unknown => {
    try { return JSON.parse(fs.readFileSync(path.join(dir,file),'utf8').replace(/^\uFEFF/,'')); }
    catch (e) { throw Error(file+(e instanceof SyntaxError ? ' is not valid JSON' : ' is missing or cannot be read')); }
  };
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) throw Error('Use lowercase letters, digits and - for the folder name');
  if (slug==='pivotal-one') throw Error('This name belongs to the built-in HUD');
  const hud = json('hud.json');
  if (!isObject(hud)) throw Error('hud.json must be an object');
  if (!fs.existsSync(path.join(dir,'index.html'))) throw Error('index.html is missing');
  const scenes = hud.scenes ?? [];
  if (!Array.isArray(scenes) || !scenes.every(isName)) throw Error('hud.json: scenes must be a list of scene names');
  const settings = isObject(hud.settings) ? hud.settings : {};
  return {slug,name:text(hud.name,slug),
    settings:Object.fromEntries(Object.entries(settings).filter((e):e is [string,string]=>typeof e[1]==='string')),
    manifest:{version:text(hud.version,'1.0.0'),author:text(hud.author,''),scenes,
      radar:place(hud.radar,'radar',{left:32,top:32,size:300}),killfeed:place(hud.killfeed,'killfeed',{right:32,top:80}),
      panel:fs.existsSync(path.join(dir,'panel.json')) ? readPanel(json('panel.json')) : []}};
}

export function createHudTemplates(db:Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS hud_templates (
    hud_id INTEGER PRIMARY KEY REFERENCES huds(id) ON DELETE CASCADE,
    available INTEGER NOT NULL DEFAULT 1, manifest TEXT NOT NULL, config TEXT NOT NULL DEFAULT '{}'
  )`);
  // Not in huds: that table is written again from the files and copied column by column into the archive.
  db.exec(`CREATE TABLE IF NOT EXISTS hud_options (
    hud_id INTEGER PRIMARY KEY REFERENCES huds(id) ON DELETE CASCADE, hidden TEXT NOT NULL DEFAULT '[]',
    ct_color TEXT, t_color TEXT, team_logo_color TEXT, sponsor_logo_color TEXT
  )`);
  const columns = (db.pragma('table_info(hud_options)') as {name:string}[]).map(c=>c.name);
  for (const column of ["hidden TEXT NOT NULL DEFAULT '[]'",'ct_color TEXT','t_color TEXT','team_logo_color TEXT','sponsor_logo_color TEXT'])
    if (!columns.includes(column.split(' ')[0])) db.exec('ALTER TABLE hud_options ADD COLUMN '+column);
}

/** The settings of a HUD `h` with the colors chosen for it in `o`. Without a choice the colors of its hud.json stay.
    Logos without a color are left out and keep their own. */
export const hudSettings = `json_patch(h.settings,json_object('ct_color',coalesce(o.ct_color,json_extract(h.settings,'$.ct_color')),
  't_color',coalesce(o.t_color,json_extract(h.settings,'$.t_color')),
  'team_logo_color',o.team_logo_color,'sponsor_logo_color',o.sponsor_logo_color))`;

/** Reads the folders again. A template whose folder is gone keeps its events and settings, so it can come back.
    Returns the folders that cannot be used. */
export function syncHudTemplates(db:Database.Database):{folder:string;error:string}[] {
  const found:Template[] = [], problems:{folder:string;error:string}[] = [];
  const folders = fs.existsSync(hudsDir) ? fs.readdirSync(hudsDir,{withFileTypes:true}) : [];
  for (const entry of folders) {
    if (!entry.isDirectory() || /^[._]/.test(entry.name)) continue;
    try { found.push(read(entry.name)); }
    catch (e) { problems.push({folder:entry.name,error:(e as Error).message}); }
  }
  db.transaction(()=>{
    db.prepare('UPDATE hud_templates SET available=0').run();
    for (const {slug,name,settings,manifest} of found) {
      const {id} = db.prepare(`INSERT INTO huds(slug,name,component,settings) VALUES (@slug,@name,@slug,@settings)
        ON CONFLICT(slug) DO UPDATE SET name=excluded.name,settings=excluded.settings RETURNING id`)
        .get({slug,name,settings:JSON.stringify(settings)}) as {id:number};
      db.prepare(`INSERT INTO hud_templates(hud_id,manifest) VALUES (?,?)
        ON CONFLICT(hud_id) DO UPDATE SET available=1,manifest=excluded.manifest`).run(id,JSON.stringify(manifest));
    }
  })();
  return problems;
}

/** Saved values that still fit the panel, and the defaults for everything else. */
export function resolveConfig(panel:Group[],saved:unknown):Config {
  const values = isObject(saved) ? saved : {};
  return Object.fromEntries(panel.map(group=>{
    const own = values[group.name];
    return [group.name,Object.fromEntries(group.inputs.map(input=>{
      const v = isObject(own) ? own[input.name] : undefined;
      return [input.name,fits(input,v) ? v : input.value];
    }))];
  }));
}

/** Label of the first value that does not fit its field. */
export function invalidField(panel:Group[],values:unknown):string|undefined {
  if (!isObject(values)) return 'the settings';
  for (const group of panel) {
    const own = values[group.name];
    for (const input of group.inputs) if (!isObject(own) || !fits(input,own[input.name])) return input.label;
  }
  return undefined;
}
