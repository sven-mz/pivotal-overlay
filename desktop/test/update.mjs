// Tries out an installed older version on Windows: its windows, the update to the version in dist/, and then a station.
// node test/update.mjs <installed exe>
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const root = path.resolve(import.meta.dirname, '..'), exe = path.resolve(process.argv[2])
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
const state = path.join(process.env.LOCALAPPDATA, 'Pivotal Overlay/server.json')
async function until(what, check, seconds = 60) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) if (await check()) return
  throw Error('Waited too long: ' + what)
}

// A server on this PC stands in for the releases on GitHub.
const express = createRequire(path.join(root, 'runtime/server/package.json'))('express')
const releases = express('#add-obs').use((req, _res, next) => { console.log(req.method, req.url); next() }).use(express.static(path.join(root, 'dist'))).listen(8099, '127.0.0.1')
writeFileSync(path.join(path.dirname(exe), 'resources/app-update.yml'), 'provider: generic\nurl: http://127.0.0.1:8099\nupdaterCacheDirName: pivotal-overlay-test\n')

const app = await _electron.launch({ executablePath: exe })
const first = await app.firstWindow()
// A new PC is asked what it is for.
const [admin] = await Promise.all([app.waitForEvent('window'), first.click('button:text-is("Use as main PC")')])
await admin.waitForSelector('text=Server online')
const before = JSON.parse(readFileSync(state, 'utf8'))
assert.notEqual(before.version, version)

const [director] = await Promise.all([app.waitForEvent('window'), admin.click('nav a[href="/director/console"]')])
await director.waitForURL('**/director/console')
assert.match(admin.url(), /\/admin\//)
await director.waitForSelector('header')
assert.equal(await director.locator('a[title="Back to admin"]').count(), 0)

// The shortcuts of the Director reach it while no window of the app is in front.
const post = async (url, body) => (await fetch('http://127.0.0.1:3000/api' + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json()
for (const name of ['A', 'B']) await post('/teams', { name, short_name: name })
const match = await post('/matches', { team1_id: 1, team2_id: 2, format: 'BO1' })
await director.evaluate(() => localStorage.setItem('director.global', '{"on":"1"}'))
await director.goto('http://127.0.0.1:3000/director/console/' + match.id)
await director.waitForSelector('button:has-text("Clear graphics"):enabled')
await until('the shortcut', () => app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Ctrl+Alt+F8')))
await app.evaluate(({ BrowserWindow }) => { for (const win of BrowserWindow.getAllWindows()) win.hide() })
execFileSync('powershell', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^%{F8}')"])
await director.waitForSelector('button:has-text("Restore graphics")', { state: 'attached' })
console.log('The shortcut works')

/** Clicks the update entry of the menu and answers every question with the first button. */
const click = live => app.evaluate(async ({ dialog, Menu }, live) => {
  const real = globalThis.fetch, asked = []
  if (live) globalThis.fetch = async () => ({ json: async () => ({ live: ['A vs B'] }) })
  dialog.showMessageBox = async options => { asked.push(options.message); return { response: 0 } }
  Menu.getApplicationMenu().getMenuItemById('update').click()
  await new Promise(done => setTimeout(done, 1500))
  globalThis.fetch = real
  return asked
}, live)
await until('the download', () => app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('update').label.startsWith('Restart to update')))
assert.deepEqual(await click(true), ['A vs B is live.'])
assert.equal(JSON.parse(readFileSync(state, 'utf8')).pid, before.pid)


// An installer that is gone must not take the overlay with it.
const pending = path.join(process.env.LOCALAPPDATA, 'pivotal-overlay-test/pending')
for (const name of readdirSync(pending)) if (name.endsWith('.exe')) rmSync(path.join(pending, name))
assert.equal((await click(false)).at(-1), 'The downloaded update is gone.')
assert.equal(JSON.parse(readFileSync(state, 'utf8')).pid, before.pid)
await until('the second download', () => app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('update').label.startsWith('Restart to update')))

await click(false).catch(() => { /* The app quits before it can answer. */ })
await until('the new version', async () => {
  try {
    const now = JSON.parse(readFileSync(state, 'utf8'))
    return now.version === version && (await (await fetch('http://127.0.0.1:3000/health')).json()).instance === now.instance
  } catch { return false }
}, 120)
console.log('Updated from', before.version, 'to', version)
releases.close()

// A second app as a station of the updated one, with a CS2 folder and a program called cs2.exe that stand in for the game.
const temp = mkdtempSync(path.join(tmpdir(), 'pivotal-')), cs2 = path.join(temp, 'cs2.exe')
const cfg = path.join(temp, 'steam/steamapps/common/Counter-Strike Global Offensive/game/csgo/cfg')
mkdirSync(cfg, { recursive: true })
copyFileSync(process.execPath, cs2)
const game = spawn(cs2, ['-e', 'setInterval(() => {}, 1000)'])
const api = async (url, method = 'POST') => (await fetch('http://127.0.0.1:3000/api/stations' + url, { method, headers: { 'Content-Type': 'application/json' }, ...(method === 'POST' && { body: '{}' }) })).json()
const { id } = await api(''), { code } = await api(`/${id}/pair`)
const other = await _electron.launch({ executablePath: exe, env: { ...process.env, PIVOTAL_FOLDER: path.join(temp, 'app'), STEAM_PATH: path.join(temp, 'steam') } })
const page = await other.firstWindow()
await page.click('button:text-is("Use as station")')
// The main PC of this test lets nobody in, so another one answers.
const main = createRequire(import.meta.url)('../runtime/server/dist/discovery.js').answerSearches(3999)
await page.waitForSelector('input[type=radio][value$=":3999"]:checked')
main.close()
console.log('The search works')
await page.fill('#address', '127.0.0.1')
assert.equal(await page.locator('input[type=radio]:checked').count(), 0)
await page.fill('#code', code)
await page.click('button:text-is("Connect")')
await until('the station', async () => { const { app } = await api('/' + id, 'GET'); return app?.online && app.cs2 && app.restart })
assert.ok(existsSync(path.join(cfg, 'gamestate_integration_pivotaloverlay.cfg')))
/** Presses a button and returns the message about it. */
const press = async name => {
  // Messages of an earlier try must not count.
  await page.locator('button[aria-label=Dismiss]').evaluateAll(all => { for (const close of all) close.click() })
  await page.click(`button:text-is("${name}")`)
  return page.locator('div:has(> button[aria-label=Dismiss]) > p').last().textContent()
}
assert.match(await press('Start CS2'), /^CS2 already runs, but without/)
game.kill()
await until('the end of the game', async () => { const { app } = await api('/' + id, 'GET'); return app.online && !app.cs2 && !app.restart })
console.log('The station works')

// A program that notes how it was called stands in for Steam.
const called = path.join(temp, 'called.txt')
execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -OutputType ConsoleApplication -OutputAssembly '${path.join(temp, 'steam/steam.exe')}' -TypeDefinition 'public class P { public static void Main(string[] a) { System.IO.File.WriteAllText(@"${called}", string.Join(" ", a)); } }'`])
assert.equal(await press('Start CS2'), 'Steam starts CS2 with console port 2020.')
await until('Steam', () => existsSync(called) && readFileSync(called, 'utf8') === '-applaunch 730 -netconport 2020')
console.log('CS2 starts')

// A real OBS whose WebSocket server is still off. The app turns it on while OBS is closed.
const obs = path.join(process.env.APPDATA, 'obs-studio'), bin = path.join(process.env.OBS_FOLDER, 'bin/64bit')
mkdirSync(path.join(obs, 'plugin_config/obs-websocket'), { recursive: true })
writeFileSync(path.join(obs, 'plugin_config/obs-websocket/config.json'), JSON.stringify({ alerts_enabled: false, auth_required: true, first_load: false, server_enabled: false, server_password: 'a password', server_port: 4455 }))
// Without this, OBS starts with its wizard.
for (const name of ['global.ini', 'user.ini']) writeFileSync(path.join(obs, name), '[General]\nFirstRun=true\nEnableAutoUpdates=false\n')
assert.equal(await press('Add to OBS'), 'Start OBS, then try again.')
spawn(path.join(bin, 'obs64.exe'), ['--minimize-to-tray', '--disable-shutdown-check', '--disable-updater'], { cwd: bin, stdio: 'ignore' })
let answer
try { await until('OBS', async () => /^The overlay is now in the OBS scene/.test(answer = await press('Add to OBS')), 90) } finally { console.log(answer) }
answer = await press('Add to OBS')
console.log(answer)
assert.match(answer, /^The overlay is already in the OBS scene/)
process.exit()
