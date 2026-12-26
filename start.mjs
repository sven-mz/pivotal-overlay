// Installs what is missing, then builds the client and runs the server with it.
// With --dev it runs both with hot reload instead. Further arguments go to Vite, e.g. npm run dev -- --host
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseEnv } from 'node:util'

const root = import.meta.dirname
const [mode, ...viteArgs] = process.argv.slice(2)
const windows = process.platform === 'win32'
/** With this exit code the server asks to be started again (server/src/swap.ts). */
const RESTART = 75

function install(name) {
  const cwd = path.join(root, name)
  const stamp = path.join(cwd, 'node_modules', '.installed')
  // npm install may update the lock file, so the hash is taken again afterwards.
  const hash = () => ['package.json', 'package-lock.json']
    .reduce((sum, file) => sum.update(readFileSync(path.join(cwd, file))), createHash('sha256')).digest('hex')
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === hash()) return
  console.log(`Installing ${name} packages...`)
  // On Windows npm is a .cmd file, which only runs in a shell.
  const { status } = spawnSync('npm install', { cwd, stdio: 'inherit', shell: true })
  if (status !== 0) {
    console.error(`npm install failed in ${name}.`)
    process.exit(1)
  }
  writeFileSync(stamp, hash())
}

install('server')
install('client')

const children = []
let stopping = false

function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) {
    if (child.exitCode !== null || child.signalCode !== null) continue
    // tsx runs the server in a process of its own, which Windows would leave behind.
    if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
    else child.kill('SIGTERM')
  }
}

function build(name, script) {
  console.log(`Building the ${name}...`)
  if (spawnSync(process.execPath, script, { cwd: path.join(root, name), stdio: ['ignore', 'inherit', 'inherit'] }).status === 0) return
  console.error(`The ${name} could not be built.`)
  process.exit(1)
}

function run(name, args, stdin, env = {}) {
  const child = spawn(process.execPath, args, { cwd: path.join(root, name), stdio: [stdin, 'inherit', 'inherit'], env: { ...process.env, ...env } })
  children.push(child)
  child.on('exit', code => {
    // The server takes over restored data at its start.
    if (code === RESTART && !stopping) return run(name, args, stdin, env)
    if (!stopping) console.error(`The ${name} stopped.`)
    stop(code ?? 1)
  })
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0))

if (mode === '--dev') {
  run('server', ['node_modules/tsx/dist/cli.mjs', 'watch', 'src/index.ts'], 'ignore')
  // On another port the server would refuse the client, so Vite must not pick one.
  run('client', ['node_modules/vite/bin/vite.js', '--strictPort', ...viteArgs], 'inherit')
} else {
  build('server', ['node_modules/typescript/bin/tsc'])
  build('client', ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'error'])
  const settings = path.join(root, '.env')
  // Links in OBS from before the server had the client built in use this port.
  const { CLIENT_PORT = '5176' } = { ...(existsSync(settings) && parseEnv(readFileSync(settings, 'utf8'))), ...process.env }
  console.log(`Open http://localhost:${CLIENT_PORT}/admin/matches. Stop with Ctrl+C.`)
  run('server', ['dist/index.js'], 'ignore', { CLIENT_PORT, RESTARTS: '1' })
}
