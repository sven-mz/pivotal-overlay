import type { CS2GameState } from '../types/gamestate';

/** A flash shorter than this hardly blinds anyone. CS2 reports many that last a single update, which would only flicker. */
const SHORTEST = 150;
const FULL = 255;

/**
 * Brings the flash of every player to 0 to 255. CS2 recordings only hold 0 and 1, without a strength.
 * Data that does count to 255 is kept as it is: there a 1 is the very end of a flash.
 */
export function flashReader() {
  let graded = false;
  const since = new Map<string, number>();
  return (game: CS2GameState, now: number): CS2GameState => {
    const players = Object.entries(game.allplayers ?? {});
    const watched = game.player;
    if (watched?.state && watched.steamid && !game.allplayers?.[watched.steamid]) players.push([watched.steamid, watched]);
    graded ||= players.some(([, p]) => p.state?.flashed > 1);
    if (graded) return game;
    for (const [id, p] of players) {
      if (!p.state) continue;
      if (p.state.flashed > 0) {
        if (!since.has(id)) since.set(id, now);
      } else since.delete(id);
      const start = since.get(id);
      p.state.flashed = start !== undefined && now - start >= SHORTEST ? FULL : 0;
      if (id === watched?.steamid && watched.state) watched.state.flashed = p.state.flashed;
    }
    return game;
  };
}
