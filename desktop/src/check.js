import { listens } from './cs2.js'
import { firewall } from './firewall.js'
import { findOverlays, obsLogin, withObs } from './obs.js'
import { programs } from './station.js'

/** What only the app can tell about this PC, for the setup check in the admin. Changes nothing.
    @param {{port:number, network:boolean, isOwn:(url:string)=>boolean}} options `port` is the console port of CS2, `isOwn` knows the links of this server */
export async function checkPc({ port, network, isOwn }) {
  const found = await programs()
  const obs = async () => {
    try {
      const overlays = await withObs(await obsLogin(undefined, undefined, false), findOverlays)
      return { ok: true, overlays: overlays.filter(o => isOwn(o.link)).map(({ scene, link }) => ({ scene, path: new URL(link).pathname })) }
    } catch (error) { return { ok: false, text: error.message, overlays: [] } }
  }
  const [open, answer, reachable] = await Promise.all([listens(port), obs(), network ? firewall(process.execPath) : undefined])
  return { cs2: { runs: found.has('cs2.exe') || found.has('cs2'), port: open }, obs: answer, reachable }
}
