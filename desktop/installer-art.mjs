// Draws the pictures of the installer from the logo: npm run art
// They are checked in, so this only runs after a change. It needs Google Chrome, or another Chromium in CHROME.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'

const here = import.meta.dirname
/** Twice the size, so they stay sharp where Windows enlarges everything. */
const scale = 2
const logo = readFileSync(path.join(here, '../client/public/logo.svg'), 'utf8')
const font = readFileSync(path.join(here, '../client/node_modules/@fontsource-variable/sofia-sans/files/sofia-sans-latin-wght-normal.woff2'), 'base64')

const page = (body, css) => `<style>
  @font-face { font-family: Sofia; font-weight: 1 1000; src: url(data:font/woff2;base64,${font}) }
  * { margin: 0; box-sizing: border-box } body { position: relative; height: 100vh; overflow: hidden; font-family: Sofia }
  svg { display: block } ${css}</style>${body}`
const name = '<p>Pivotal<br>Overlay</p>'

/** The sizes are those that the installer shows on a normal screen. */
const pictures = {
  // Beside the first and the last page.
  installerSidebar: { width: 164, height: 314, html: page(`${logo}${name}`, `
    body { background: #0f1013 }
    svg { position: absolute; left: 22px; top: 118px; width: 226px; height: 226px } svg g { fill: #76e3c2 }
    p { position: absolute; left: 20px; top: 20px; color: #fff; font-size: 30px; line-height: 29px; font-weight: 800; letter-spacing: -.4px }`) },
  // In the corner of the pages between, on white.
  installerHeader: { width: 150, height: 57, html: page(`${logo}${name}`, `
    body { background: #fff; display: flex; align-items: center; justify-content: flex-end; gap: 9px; padding-right: 12px }
    svg { width: 32px; height: 32px } svg g { fill: #0b7358 }
    p { color: #0f1013; font-size: 16px; line-height: 15px; font-weight: 800 }`) },
}

/** A bitmap with 24 bits per pixel, the only kind the installer reads. Its rows go from the bottom up and are padded to four bytes. */
function bitmap(width, height, rgba) {
  const row = Math.ceil(width * 3 / 4) * 4, file = Buffer.alloc(54 + row * height)
  file.write('BM')
  file.writeUInt32LE(file.length, 2)
  file.writeUInt32LE(54, 10)
  file.writeUInt32LE(40, 14)
  file.writeInt32LE(width, 18)
  file.writeInt32LE(height, 22)
  file.writeUInt16LE(1, 26)
  file.writeUInt16LE(24, 28)
  file.writeUInt32LE(row * height, 34)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const from = (y * width + x) * 4, to = 54 + (height - 1 - y) * row + x * 3
    file[to] = rgba[from + 2]
    file[to + 1] = rgba[from + 1]
    file[to + 2] = rgba[from]
  }
  return file
}

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' })
for (const [file, { width, height, html }] of Object.entries(pictures)) {
  const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale })
  await tab.setContent(html)
  await tab.evaluate(() => document.fonts.ready)
  const png = (await tab.screenshot()).toString('base64')
  const pixels = await tab.evaluate(async png => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + png
    await image.decode()
    const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')
    canvas.drawImage(image, 0, 0)
    return [...canvas.getImageData(0, 0, image.width, image.height).data]
  }, png)
  writeFileSync(path.join(here, 'build', file + '.bmp'), bitmap(width * scale, height * scale, pixels))
}
await browser.close()
