import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

/* What touches CS2 on the PC it runs on. The desktop app uses this file on a station too, where there is no server, so it must not open the database. */

/** Only ever this PC: CS2 must run with -netconport. */
export function sendConsole(port:number,lines:string[]) {
  return new Promise<void>((resolve,reject)=>{
    const socket = net.connect({host:'127.0.0.1',port});
    socket.setTimeout(3000,()=>socket.destroy(new Error('timeout')));
    socket.on('error',reject);
    socket.on('data',()=>{});
    socket.on('connect',async()=>{
      for (const line of lines) {
        socket.write(line+'\r\n');
        await new Promise(next=>setTimeout(next,10));
      }
      socket.end(()=>resolve());
    });
  });
}

export const configName = 'gamestate_integration_pivotaloverlay.cfg';
/** Typed into the CS2 console as `exec hud_off` and `exec hud_on`: the game's own HUD would show below the overlay. */
export const hudConfigs:Record<string,string> = {
  'hud_off.cfg':`// Crosshair only: hides HUD, killfeed, radar, names, x-ray, Tab scoreboard
sv_cheats 1
cl_drawhud 1
cl_draw_only_deathnotices 1
cl_drawhud_force_deathnotices -1
cl_drawhud_force_radar -1
cl_drawhud_force_teamid_overhead -1
spec_show_xray 0
cl_show_observer_crosshair 2
unbind tab
echo "HUD OFF - crosshair only"
`,
  'hud_on.cfg':`// Restores the normal HUD
cl_drawhud 1
cl_draw_only_deathnotices 0
cl_drawhud_force_deathnotices 0
cl_drawhud_force_radar 0
cl_drawhud_force_teamid_overhead 0
spec_show_xray 1
bind tab +showscores
echo "HUD ON"
// Keep last: the commands above may need cheats enabled
sv_cheats 0
`};

function steamRoots() {
  if (process.env.STEAM_PATH) return [process.env.STEAM_PATH];
  const home = os.homedir();
  if (process.platform!=='win32') return [path.join(home,'.steam/steam'),path.join(home,'.local/share/Steam'),path.join(home,'Library/Application Support/Steam')];
  const roots = ['C:\\Program Files (x86)\\Steam'];
  try {
    const found = /SteamPath\s+REG_SZ\s+(.+)/.exec(execFileSync('reg',['query','HKCU\\Software\\Valve\\Steam','/v','SteamPath'],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}));
    if (found) roots.unshift(found[1].trim());
  } catch {/* Steam is not registered for this user. */}
  return roots;
}
/** The CS2 config folder. Steam lists further libraries, for example on other drives. */
export function findCs2() {
  for (const root of steamRoots()) {
    const libraries = [root];
    try {
      const list = fs.readFileSync(path.join(root,'steamapps','libraryfolders.vdf'),'utf8');
      for (const m of list.matchAll(/"path"\s+"([^"]+)"/g)) libraries.push(m[1].replace(/\\\\/g,'\\'));
    } catch {/* Only the main library. */}
    for (const library of libraries) {
      const folder = path.join(library,'steamapps','common','Counter-Strike Global Offensive','game','csgo','cfg');
      if (fs.existsSync(folder)) return folder;
    }
  }
  return null;
}
