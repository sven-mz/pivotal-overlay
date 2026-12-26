import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { addOverlay, findOverlays, obsLogin, withObs } from '../src/obs.js'

const { WebSocketServer } = createRequire(import.meta.url)('../../server/node_modules/ws')
const folder = mkdtempSync(path.join(tmpdir(), 'obs-')), config = path.join(folder, 'plugin_config/obs-websocket/config.json')
afterEach(() => { rmSync(folder, { recursive: true, force: true }); mkdirSync(path.dirname(config), { recursive: true }) })
const url = 'http://127.0.0.1:3000/overlay/live'

/** An OBS with these scenes, each a list of its sources, and the links of the browser sources. */
function fake({ scenes = { Game: [] }, links = {}, groups = {}, preview, canvas = [1920, 1080] } = {}) {
  const log = []
  const request = async (type, data) => {
    if (!type.startsWith('Get')) log.push([type, data])
    switch (type) {
      case 'GetCurrentPreviewScene': if (!preview) throw Error('Studio mode is off'); return { currentPreviewSceneName: preview }
      case 'GetCurrentProgramScene': return { currentProgramSceneName: Object.keys(scenes)[0] }
      case 'GetSceneList': return { scenes: Object.keys(scenes).map(sceneName => ({ sceneName })) }
      case 'GetInputList': return { inputs: [{ inputName: 'Camera', inputKind: 'dshow_input' }, ...Object.keys(links).map(inputName => ({ inputName, inputKind: 'browser_source' }))] }
      case 'GetSceneItemList': return { sceneItems: scenes[data.sceneName].map(sourceName => ({ sourceName, isGroup: sourceName in groups })) }
      case 'GetGroupSceneItemList': return { sceneItems: groups[data.sceneName].map(sourceName => ({ sourceName })) }
      case 'GetInputSettings': return { inputSettings: { url: links[data.inputName] } }
      case 'GetVideoSettings': return { baseWidth: canvas[0], baseHeight: canvas[1] }
      default: return { sceneItemId: 7 }
    }
  }
  return { log, request }
}
const no = () => assert.fail('Nothing to ask')

test('a new overlay gets a free name and fills the picture', async () => {
  const { log, request } = fake({ links: { Chat: 'https://example.com/overlay' } })
  assert.match(await addOverlay(request, url, no), /now in the OBS scene Game/)
  assert.equal(log.length, 1)
  assert.deepEqual([log[0][0], log[0][1].inputName, log[0][1].inputSettings.url], ['CreateInput', 'Pivotal Overlay', url])
  const taken = fake({ scenes: { Game: [], 'Pivotal Overlay': [] }, canvas: [2560, 1440] })
  await addOverlay(taken.request, url, no)
  assert.equal(taken.log[0][1].inputName, 'Pivotal Overlay 2')
  assert.equal(taken.log[1][1].sceneItemTransform.boundsWidth, 2560)
})
test('the same link is never added twice, and is reused in another scene', async () => {
  const there = fake({ scenes: { Game: ['HUD'] }, links: { HUD: url } })
  assert.match(await addOverlay(there.request, url, no), /already/)
  assert.deepEqual(there.log, [])
  const elsewhere = fake({ scenes: { Game: ['HUD'], Next: [] }, links: { HUD: url }, preview: 'Next' })
  await addOverlay(elsewhere.request, url, no)
  assert.deepEqual(elsewhere.log, [['CreateSceneItem', { sceneName: 'Next', sourceName: 'HUD' }]])
})
test('overlays are found in every scene and in groups, and nothing is changed', async () => {
  const { log, request } = fake({ scenes: { Game: ['HUD'], Break: ['Chat'], Next: ['All'] }, groups: { All: ['HUD'] }, links: { HUD: url, Chat: 'https://example.com/chat' } })
  assert.deepEqual(await findOverlays(request), [{ scene: 'Game', link: url }, { scene: 'Next', link: url }])
  assert.deepEqual(log, [])
  assert.deepEqual(await findOverlays(fake().request), [])
})
test('another overlay in the scene is only replaced after a yes', async () => {
  const obs = () => fake({ scenes: { Game: ['HUD'] }, links: { HUD: 'http://localhost:5176/overlay/station/1' } })
  const kept = obs()
  assert.equal(await addOverlay(kept.request, url, async () => false), '')
  assert.deepEqual(kept.log, [])
  const changed = obs()
  await addOverlay(changed.request, url, async () => true)
  assert.deepEqual(changed.log, [['SetInputSettings', { inputName: 'HUD', inputSettings: { url }, overlay: true }]])
})

test('the login comes from the settings of OBS', async () => {
  mkdirSync(path.dirname(config), { recursive: true })
  const put = value => writeFileSync(config, JSON.stringify(value))
  put({ server_enabled: true, server_port: 4456, auth_required: true, server_password: 'secret' })
  assert.deepEqual(await obsLogin(folder, true), { port: 4456, password: 'secret' })
  await assert.rejects(obsLogin(folder, false), /^Error: Start OBS, then/)
  put({ server_enabled: false, server_password: 'secret', alerts_enabled: true })
  await assert.rejects(obsLogin(folder, true), /Enable WebSocket server/)
  assert.equal(JSON.parse(readFileSync(config, 'utf8')).server_enabled, false)
  // The setup check only looks.
  await assert.rejects(obsLogin(folder, false, false), /^Error: Start OBS\. In OBS/)
  assert.equal(JSON.parse(readFileSync(config, 'utf8')).server_enabled, false)
  // While OBS is closed the app switches the server on itself, and keeps what else was set.
  await assert.rejects(obsLogin(folder, false), /^Error: Start OBS, then/)
  assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), { server_enabled: true, server_password: 'secret', alerts_enabled: true, first_load: false })
  put({ server_enabled: false })
  await assert.rejects(obsLogin(folder, false))
  assert.match((await obsLogin(folder, true)).password, /^\w{24}$/)
})
test('older versions of OBS keep the login in global.ini', async () => {
  writeFileSync(path.join(folder, 'global.ini'), '\uFEFF[General]\r\nServerPort=1\r\n[OBSWebSocket]\r\nServerEnabled=true\r\nServerPort=4460\r\nAuthRequired=true\r\nServerPassword=a=b\r\n[Other]\r\n')
  assert.deepEqual(await obsLogin(folder, true), { port: 4460, password: 'a=b' })
  await assert.rejects(obsLogin(path.join(folder, 'none'), true), /not found/)
})

test('the connection logs in, answers, and says when OBS refuses or goes away', async () => {
  const hash = text => createHash('sha256').update(text).digest('base64')
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  await new Promise(done => server.once('listening', done))
  server.on('connection', ws => {
    ws.send(JSON.stringify({ op: 0, d: { authentication: { salt: 's', challenge: 'c' } } }))
    ws.on('message', text => {
      const { op, d } = JSON.parse(text)
      if (op === 1) return d.authentication === hash(hash('secrets') + 'c') ? ws.send(JSON.stringify({ op: 2, d: {} })) : ws.close(4009)
      if (d.requestType === 'Close') return ws.close()
      const result = d.requestType === 'Good'
      ws.send(JSON.stringify({ op: 7, d: { requestId: d.requestId, requestType: d.requestType, requestStatus: { result, comment: 'No.' }, responseData: result ? { a: 1 } : undefined } }))
    })
  })
  const { port } = server.address(), login = { port, password: 'secret' }
  assert.deepEqual(await withObs(login, request => request('Good')), { a: 1 })
  await assert.rejects(withObs(login, request => request('Bad')), /OBS refused: No\./)
  await assert.rejects(withObs(login, request => request('Close')), /OBS was closed/)
  await assert.rejects(withObs({ port, password: 'wrong' }, no), /refused the password/)
  server.close()
  await assert.rejects(withObs({ port: 1, password: '' }, no), /does not answer/)
})
