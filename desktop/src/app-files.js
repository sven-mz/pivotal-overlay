import { net, protocol } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

protocol.registerSchemesAsPrivileged([{ scheme: 'pivotal', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

/** Address of a window of the app itself, such as `page: 'settings'`. */
export const appPage = query => 'pivotal://app/app.html?' + new URLSearchParams(query)

/** The settings and the window about this PC are pages of the client, but the server may not run when they are needed. So the app hands out the built files itself.
    @param {string} client folder of the built client */
export function serveClient(client) {
  protocol.handle('pivotal', async request => {
    const file = path.join(client, decodeURIComponent(new URL(request.url).pathname))
    if (!file.startsWith(client + path.sep)) return new Response(null, { status: 404 })
    try {
      const { body, headers } = await net.fetch(pathToFileURL(file).href)
      return new Response(body, { headers: { 'Content-Type': headers.get('Content-Type') ?? '',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self'" } })
    } catch { return new Response(null, { status: 404 }) }
  })
}
