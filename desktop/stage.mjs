// Collects the built server and client in runtime/, in the same layout as the project, because the server finds its files that way.
// With a platform such as win32-x64, only the database binary for it is kept.
import { spawnSync } from 'node:child_process'
import { cpSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..'), runtime = path.join(import.meta.dirname, 'runtime')
const platform = process.argv[2] ?? `${process.platform}-${process.arch}`

function npm(args, cwd) {
  // On Windows npm is a .cmd file, which only runs in a shell.
  if (spawnSync('npm ' + args, { cwd, stdio: 'inherit', shell: true }).status !== 0) process.exit(1)
}
const own = ['uploads', 'hltv'].map(name => path.join(root, 'server/images', name))
const copy = name => cpSync(path.join(root, name), path.join(runtime, name), { recursive: true, filter: from => !own.includes(from) })

rmSync(path.join(root, 'server/dist'), { recursive: true, force: true })
for (const name of ['server', 'client']) {
  npm('ci', path.join(root, name))
  npm('run build', path.join(root, name))
}
rmSync(runtime, { recursive: true, force: true })
for (const name of ['server/dist', 'server/images', 'server/package.json', 'server/package-lock.json', 'server/.npmrc',
  'client/dist', 'client/src/huds/pivotal-one/hud.json', 'huds', 'LICENSE']) copy(name)
npm('ci --omit=dev', path.join(runtime, 'server'))

const sqlite = path.join(runtime, 'server/node_modules/better-sqlite3')
for (const name of ['deps', 'src']) rmSync(path.join(sqlite, name), { recursive: true, force: true })
const binaries = readdirSync(path.join(sqlite, 'prebuilds'))
if (!binaries.includes(platform + '.node')) throw Error('better-sqlite3 has no binary for ' + platform)
for (const name of binaries) if (name !== platform + '.node') rmSync(path.join(sqlite, 'prebuilds', name))
