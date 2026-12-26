import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { programs } from './station.js'

const NAME = 'Pivotal Overlay'
const HOW = 'In OBS, choose Tools, WebSocket Server Settings, turn on Enable WebSocket server and press OK. Then try again.'
/** Where OBS keeps its settings. */
const standard = () => process.platform === 'win32' ? path.join(process.env.APPDATA ?? '', 'obs-studio') : path.join(process.env.HOME ?? '', '.config/obs-studio')
const read = file => { try { return readFileSync(file, 'utf8').replace(/^\uFEFF/, '') } catch { return undefined } }

/** Port and password of the WebSocket server in the OBS of this PC. The errors say what to do. With `prepare` it is turned on while OBS is closed. */
export async function obsLogin(folder = standard(), runs, prepare = true) {
  if (!existsSync(folder)) throw Error('OBS was not found on this PC. Start it once, or connect it by hand.')
  runs ??= (await programs()).has(process.platform === 'win32' ? 'obs64.exe' : 'obs')
  const file = path.join(folder, 'plugin_config/obs-websocket/config.json')
  let saved
  try { saved = JSON.parse(read(file)) } catch { /* Older versions of OBS have it elsewhere. */ }
  if (prepare && saved && !saved.server_enabled && !runs) {
    // OBS reads this only at its start, and would overwrite it while it runs.
    saved = { ...saved, first_load: false, server_enabled: true, ...(!saved.server_password && { auth_required: true, server_password: randomBytes(12).toString('hex') }) }
    writeFileSync(file, JSON.stringify(saved, null, 4))
  }
  const old = saved ? undefined : /\[OBSWebSocket\]([^[]*)/.exec(read(path.join(folder, 'global.ini')) ?? '')?.[1]
  const entry = name => new RegExp(`^${name}=(.*)$`, 'm').exec(old ?? '')?.[1].trim()
  const on = saved ? saved.server_enabled : entry('ServerEnabled') === 'true'
  if (!runs) throw Error(on ? 'Start OBS, then try again.' : 'Start OBS. ' + HOW)
  if (!on) throw Error(HOW)
  const secret = saved ? saved.auth_required !== false : entry('AuthRequired') !== 'false'
  return { port: Number(saved ? saved.server_port : entry('ServerPort')) || 4455, password: secret ? String((saved ? saved.server_password : entry('ServerPassword')) ?? '') : '' }
}

const hash = text => createHash('sha256').update(text).digest('base64')
/** Runs `work` with a function that sends one request to OBS (obs-websocket v5). */
export function withObs({ port, password }, work) {
  return new Promise((done, fail) => {
    const ws = new WebSocket('ws://127.0.0.1:' + port), open = new Map()
    let id = 0
    const end = (settle, value) => { clearTimeout(timer); settle(value); ws.close() }
    // A question to the user can take longer, so this only covers the login.
    const timer = setTimeout(() => end(fail, Error('OBS does not answer. Restart it, then try again.')), 5000)
    const request = (requestType, requestData = {}) => new Promise((good, bad) => {
      if (ws.readyState !== 1) return bad(Error('OBS was closed.'))
      open.set(String(++id), { good, bad })
      ws.send(JSON.stringify({ op: 6, d: { requestId: String(id), requestType, requestData } }))
    })
    ws.onmessage = event => {
      const { op, d } = JSON.parse(event.data)
      if (op === 0) {
        const auth = d.authentication
        ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, eventSubscriptions: 0, ...(auth && { authentication: hash(hash(password + auth.salt) + auth.challenge) }) } }))
      } else if (op === 2) {
        clearTimeout(timer)
        work(request).then(value => end(done, value), error => end(fail, error))
      } else if (op === 7) {
        const { good, bad } = open.get(d.requestId) ?? {}
        open.delete(d.requestId)
        if (d.requestStatus.result) good?.(d.responseData ?? {})
        else bad?.(Error('OBS refused: ' + (d.requestStatus.comment || d.requestType)))
      }
    }
    ws.onclose = event => {
      const error = Error(event.code === 4009 ? 'OBS refused the password. Restart OBS, then try again.'
        : open.size ? 'OBS was closed.' : 'OBS does not answer. Restart it, then try again.')
      for (const { bad } of open.values()) bad(error)
      end(fail, error)
    }
  })
}

/** The path of an overlay link, wherever its server is. */
const overlayOf = url => { try { return /^\/overlay\/(station\/)?[\w-]+$/.exec(new URL(url).pathname)?.[0] } catch { return undefined } }

/** The browser sources among these inputs that show an overlay. */
async function overlaySources(request, inputs) {
  const ours = []
  for (const { inputName, inputKind } of inputs) if (inputKind === 'browser_source') {
    const link = (await request('GetInputSettings', { inputName })).inputSettings.url
    if (overlayOf(link)) ours.push({ name: inputName, link })
  }
  return ours
}
/** Every scene that has an overlay, also inside a group, with the link. */
export async function findOverlays(request) {
  const ours = await overlaySources(request, (await request('GetInputList')).inputs), found = []
  if (!ours.length) return found
  for (const { sceneName: scene } of (await request('GetSceneList')).scenes) {
    const { sceneItems } = await request('GetSceneItemList', { sceneName: scene })
    for (const group of sceneItems.filter(item => item.isGroup)) sceneItems.push(...(await request('GetGroupSceneItemList', { sceneName: group.sourceName })).sceneItems)
    for (const { name, link } of ours) if (sceneItems.some(item => item.sourceName === name)) found.push({ scene, link })
  }
  return found
}

/** Puts the overlay into the scene that is open in OBS and says what was done. `replace` is asked before a source gets another link. */
export async function addOverlay(request, url, replace) {
  // In studio mode people work on the preview, and what is on air stays as it is.
  const scene = await request('GetCurrentPreviewScene').then(r => r.currentPreviewSceneName, () => undefined) ?? (await request('GetCurrentProgramScene')).currentProgramSceneName
  const { inputs } = await request('GetInputList'), { sceneItems } = await request('GetSceneItemList', { sceneName: scene })
  const ours = (await overlaySources(request, inputs)).map(o => ({ ...o, here: sceneItems.some(item => item.sourceName === o.name) }))
  const same = ours.find(o => o.link === url && o.here) ?? ours.find(o => o.link === url)
  if (same?.here) return `The overlay is already in the OBS scene ${scene}.`
  const other = ours.find(o => o.here)
  if (other) {
    if (!await replace(scene)) return ''
    await request('SetInputSettings', { inputName: other.name, inputSettings: { url }, overlay: true })
    return `The overlay in the OBS scene ${scene} has the new link.`
  }
  let item
  if (same) item = await request('CreateSceneItem', { sceneName: scene, sourceName: same.name })
  else {
    // Scenes and sources share their names.
    const { scenes } = await request('GetSceneList'), used = new Set([...inputs.map(i => i.inputName), ...scenes.map(s => s.sceneName)])
    let inputName = NAME
    for (let n = 2; used.has(inputName); n++) inputName = NAME + ' ' + n
    item = await request('CreateInput', { sceneName: scene, inputName, inputKind: 'browser_source', inputSettings: { url, width: 1920, height: 1080, shutdown: false, restart_when_active: false } })
  }
  const { baseWidth, baseHeight } = await request('GetVideoSettings')
  if (baseWidth !== 1920 || baseHeight !== 1080) await request('SetSceneItemTransform', { sceneName: scene, sceneItemId: item.sceneItemId,
    sceneItemTransform: { positionX: 0, positionY: 0, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: baseWidth, boundsHeight: baseHeight } })
  return `The overlay is now in the OBS scene ${scene}, above everything else.`
}
