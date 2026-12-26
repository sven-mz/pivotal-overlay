import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Every file below a folder, as a path with `/`. Links and hidden files such as .git are left out. */
export function filesIn(dir:string,below=''):string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(path.join(dir,below),{withFileTypes:true}).filter(e=>!e.name.startsWith('.')).sort((a,b)=>a.name<b.name?-1:1).flatMap(e=>{
    const name = below+e.name;
    return e.isDirectory() ? filesIn(dir,name+'/') : e.isFile() ? [name] : [];
  });
}
/** The same for a file or a folder with the same content. An editor that changes only the line ends changes nothing. */
export function contentOf(at:string) {
  const sum = createHash('sha256'), add = (name:string,file:string) => {
    const data = fs.readFileSync(file).toString('latin1').replace(/\r\n/g,'\n');
    sum.update(JSON.stringify([name,data.length])).update(data,'latin1');
  };
  if (fs.statSync(at).isFile()) add('',at);
  else for (const name of filesIn(at)) add(name,path.join(at,name));
  return sum.digest('hex');
}
