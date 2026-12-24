import type {Scene} from '@/director/program';

// Duration in seconds, broadcast scene, optional game fixture and the chapter that starts there.
const sequence: [number, Scene, string | undefined, string?][] = [
  [12, 'teams', undefined, 'Team lineups'],
  [4, 'loading', undefined, 'Map loading'],
  [8, 'scoreboard', undefined, 'Scoreboard'],
  [7, 'economy', undefined, 'Economy'],
  [16, 'game', 'normal', 'Round in play'],
  [5, 'game', 'clutch', '1v3 clutch'],
  [3, 'bomb', 'clutch', 'Bomb planted'],
  [10, 'bomb', 'duel', '1v1 duel'],
  // As on air, the round banner comes first, so the duel can end before the clutch card takes its place.
  [3, 'round', 'clutchWin', 'Round won'],
  [4, 'clutchWin', undefined, 'Clutch won'],
  [4, 'roundMvp', 'clutchWin', 'Round MVP'],
  [6, 'results', undefined, 'Results'],
  [5, 'mvp', 'results', 'Map MVP'],
  [5, 'champion', 'results', 'Tournament winner'],
];

export const simulationDuration = sequence.reduce((sum, [seconds]) => sum + seconds, 0);

/** Where each part of the simulation starts, in seconds, to jump straight to it. */
export const simulationChapters: {start: number; name: string}[] = [];
sequence.reduce((start, [duration, , , name]) => {
  if (name) simulationChapters.push({start, name});
  return start + duration;
}, 0);

/** The second in which the round begins. */
export const simulationRound = simulationChapters.find(c => c.name === 'Round in play')!.start;

export function simulationFrame(tick: number) {
  let elapsed = tick % simulationDuration;
  for (const [index, [duration, scene, fixture = scene]] of sequence.entries()) {
    if (elapsed < duration) {
      // The round banner, the clutch and the MVP card share a single round-over countdown.
      let remaining = duration - elapsed;
      for (let next = index + 1; fixture === 'clutchWin' && (sequence[next]?.[2] ?? sequence[next]?.[1]) === 'clutchWin'; next++) remaining += sequence[next][0];
      return {scene, fixture, elapsed, remaining};
    }
    elapsed -= duration;
  }
  throw new RangeError('Invalid simulation tick');
}
