import { afterEach, beforeEach, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { presses } from '../src/hotkey.js'

let now, real
beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); now = 0; real = performance.now; performance.now = () => now })
afterEach(() => { mock.timers.reset(); performance.now = real })
/** When a press counts, for triggers at these times. Keys repeat every `repeat` ms. */
function counted(times, repeat = 33) {
  const found = [], trigger = presses(() => found.push(now), () => repeat)
  for (const end = times.at(-1) + 2000; now < end; now++, mock.timers.tick(1)) if (times.includes(now)) trigger()
  return found
}
/** A key that is held from `start` on. */
const hold = (start, delay, repeat, count) => [start, ...Array.from({ length: count }, (_, i) => start + delay + i * repeat)]

test('a held key counts once, at every speed that Windows offers', () => {
  for (const [delay, repeat] of [[250, 33], [500, 33], [1000, 33], [250, 400], [1000, 400]]) {
    now = 0
    assert.deepEqual(counted(hold(0, delay, repeat, 20), repeat), [0], `${delay} ${repeat}`)
  }
})
test('presses shortly after each other all count', () => {
  for (const gap of [120, 300, 500, 800, 1500]) {
    now = 0
    const found = counted([0, gap, 2 * gap])
    assert.equal(found.length, 3, `${gap}`)
    // The answer comes without a delay that could be noticed.
    found.forEach((at, i) => assert.ok(at - i * gap < 100, `${gap}: ${found}`))
  }
})
test('a press right after a held key counts', () => {
  const held = hold(0, 500, 33, 10)
  const [first, second, ...more] = counted([...held, held.at(-1) + 300])
  assert.deepEqual([first, more], [0, []])
  assert.ok(second - held.at(-1) - 300 < 100, `${second}`)
})
