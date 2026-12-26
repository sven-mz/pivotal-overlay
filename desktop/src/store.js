import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** The settings in this file, or undefined if there is none yet. Throws if it cannot be read, so nobody takes that for a first start. */
export function readSettings(file) {
  let text
  try { text = readFileSync(file, 'utf8') } catch (error) { if (error.code === 'ENOENT') return undefined; throw error }
  const settings = JSON.parse(text)
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw Error('There are no settings in ' + file)
  return settings
}

/** Replaces the file in one step, so a crash leaves the old or the new settings but never half of them. */
export function writeSettings(file, settings) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file + '.new', JSON.stringify(settings, null, 2), { mode: 0o600, flush: true })
  renameSync(file + '.new', file)
}
