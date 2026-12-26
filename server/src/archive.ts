import fs from 'node:fs';
import path from 'node:path';

/* One file with the whole data folder in it: a plain tar, which Windows and every other system can open too.
   Only what an export needs: files, long and foreign names, and sizes over 8 GB. */
const BLOCK = 512;
export type Entry = {name:string;/** A file on the disk, or the content itself. */ from:string|Buffer};
/** The file is no export of this program, or a broken one. */
export class Unreadable extends Error {}

function header(name:string,size:number,type:'0'|'x',time:number) {
  const block = Buffer.alloc(BLOCK), octal = (n:number,at:number,length:number) => block.write(n.toString(8).padStart(length-1,'0')+'\0',at,'latin1');
  block.write(name,0,100,'latin1');
  octal(0o644,100,8);octal(0,108,8);octal(0,116,8);
  // Too large for the field, so the line in front of the file has it.
  octal(size<8**11?size:0,124,12);octal(Math.floor(time/1000),136,12);
  block.write('        '+type,148,'latin1');
  block.write('ustar\x0000',257,'latin1');
  octal(block.reduce((sum,byte)=>sum+byte,0),148,7);
  return block;
}
const rest = (size:number) => (BLOCK-size%BLOCK)%BLOCK;
/** `12 path=a.txt\n`, where the number counts the whole line. */
function line(key:string,value:string) {
  const text = ` ${key}=${value}\n`, bytes = Buffer.byteLength(text);
  let length = bytes+1;
  while (length!==bytes+String(length).length) length = bytes+String(length).length;
  return length+text;
}

/** The archive as a stream of its parts. */
export async function* pack(entries:Iterable<Entry>):AsyncGenerator<Buffer> {
  for (const {name,from} of entries) {
    const file = typeof from==='string' ? await fs.promises.open(from) : undefined;
    try {
      const info = await file?.stat(), size = info ? info.size : (from as Buffer).length, time = info?.mtimeMs ?? Date.now();
      const plain = /^[\x20-\x7e]{1,100}$/.test(name);
      if (!plain||size>=8**11) {
        const more = Buffer.from((plain?'':line('path',name))+(size>=8**11?line('size',String(size)):''));
        yield header('more',more.length,'x',time);
        yield more;
        yield Buffer.alloc(rest(more.length));
      }
      yield header(plain?name:'file',size,'0',time);
      if (!file) yield from as Buffer;
      // A file that grows meanwhile is cut off at the size that was announced.
      else if (size) {
        let read = 0;
        for await (const part of file.createReadStream({end:size-1,autoClose:false})) {read += part.length;yield part;}
        if (read!==size) throw Error(name+' changed while it was read.');
      }
      yield Buffer.alloc(rest(size));
    } finally {await file?.close();}
  }
  yield Buffer.alloc(2*BLOCK);
}

/** Reads a stream in pieces of any size. */
function reader(source:AsyncIterable<Buffer>) {
  const parts = source[Symbol.asyncIterator]();
  let left:Buffer = Buffer.alloc(0);
  async function* take(size:number) {
    while (size) {
      if (!left.length) {
        const next = await parts.next();
        if (next.done) throw new Unreadable('The file is not complete.');
        left = next.value;
      }
      const part = left.subarray(0,size);
      left = left.subarray(part.length);
      size -= part.length;
      yield part;
    }
  }
  return {take,all:async(size:number)=>{const list = [];for await (const part of take(size)) list.push(part);return Buffer.concat(list);},
    /** The compression has its checksum at the end, so everything is read to the last byte. */
    end:async()=>{while (!(await parts.next()).done) {/* Only zeros. */}}};
}
/** Whether a name stays inside its folder on every system. */
const safe = (name:string) => name.length<1000 && name.split('/').every(part=>part && !/^\.\.?$|[\\:*?"<>|\p{Cc}]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/iu.test(part));

/** Writes the files of an archive into a new folder. `wanted` refuses names that do not belong into it. */
export async function unpack(source:AsyncIterable<Buffer>,dir:string,wanted:(name:string)=>boolean) {
  const {take,all,end} = reader(source);
  let more:Record<string,string> = {};
  for (;;) {
    const block = await all(BLOCK), number = (at:number,length:number) => parseInt(block.toString('latin1',at,at+length),8);
    if (!block.some(byte=>byte)) return end();
    const text = (at:number,length:number) => block.toString('utf8',at,at+length).split('\0')[0];
    const sum = block.reduce((total,byte,i)=>total+(i>=148&&i<156?32:byte),0), type = text(156,1);
    if (number(148,8)!==sum) throw new Unreadable('This is no export of Pivotal Overlay.');
    const size = Number(more.size ?? number(124,12)), prefix = text(345,155), name = more.path ?? (prefix?prefix+'/':'')+text(0,100), time = number(136,12);
    if (!Number.isSafeInteger(size)||size<0) throw new Unreadable('The file is damaged.');
    more = {};
    if (type==='x') {
      if (size>1e6) throw new Unreadable('The file is damaged.');
      for (let data = await all(size);data.length;) {
        const length = parseInt(data.toString('latin1',0,20),10), [,key,value] = /^\d+ (\w+)=([^]*)\n$/.exec(data.toString('utf8',0,length)) ?? [];
        if (!(length>0)) throw new Unreadable('The file is damaged.');
        if (key) more[key] = value;
        data = data.subarray(length);
      }
    } else if (type==='0'||!type) {
      if (!safe(name)||!wanted(name)) throw new Unreadable(`The file holds something that does not belong into an export: ${name.slice(0,100)}`);
      const target = path.join(dir,name);
      await fs.promises.mkdir(path.dirname(target),{recursive:true});
      const file = await fs.promises.open(target,'wx');
      try {
        for await (const part of take(size)) await file.writeFile(part);
        if (time>0) await file.utimes(time,time);
      } finally {await file.close();}
    // A folder has no content. Other programs add them, and a line for the whole archive.
    } else if (!'5g'.includes(type)) throw new Unreadable('This is no export of Pivotal Overlay.');
    else await all(size);
    await all(rest(size));
  }
}
