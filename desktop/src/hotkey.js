import { run, windows } from './station.js'

/** How long Windows waits between two repeats of a held key, at the slowest setting. */
export const SLOWEST = 400

/** How long this PC waits between two repeats of a held key, in milliseconds. */
export async function repeatTime() {
  const speed = windows && /KeyboardSpeed\s+REG_SZ\s+(\d+)/.exec(await run('reg', ['query', 'HKCU\\Control Panel\\Keyboard', '/v', 'KeyboardSpeed']))
  // From 0, about 2.5 a second, to 31, about 30 a second.
  return speed ? 1000 / (2.5 + Math.min(speed[1], 31) * 27.5 / 31) : SLOWEST
}

/** Turns the triggers of a shortcut into presses. A key that is held down triggers again, after 250 ms to a second and
    then quickly, and must not switch back and forth. So a trigger in that time counts once no further one follows.
    @param {() => void} press
    @param {() => number} repeat what `repeatTime` found */
export function presses(press, repeat) {
  let last = -Infinity, held = false, timer
  return () => {
    const now = performance.now(), gap = now - last, soon = repeat() * 1.5 + 30
    last = now
    if (timer || held && gap < soon) {
      clearTimeout(timer)
      timer = undefined
      held = true
      return
    }
    held = false
    // No key repeats this early, or for the first time this late.
    if (gap < 200 || gap > 1100) return press()
    timer = setTimeout(() => { timer = undefined; press() }, soon)
  }
}
