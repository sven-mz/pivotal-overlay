type Point = { x: number; y: number };
/** The square part of the radar that is shown: its center and its width. */
export type RadarView = Point & { span: number };

/** How close the radar goes at most. */
const MAX_ZOOM = 2;
const between = (low: number, value: number, high: number) => Math.max(low, Math.min(high, value));

export const wholeRadar = (size: number): RadarView => ({ x: size / 2, y: size / 2, span: size });

/** The closest view with the bomb and everyone alive, as near to the bomb as they allow.
    `margin` is the room a dot needs to the edge, in pixels of the picture. */
export function bombView(bomb: Point, players: Point[], size: number, margin: number): RadarView {
  const range = (axis: "x" | "y") => {
    const all = [bomb, ...players].map((p) => p[axis]);
    return [Math.max(0, Math.min(...all)), Math.min(size, Math.max(...all))];
  };
  const [left, right] = range("x"), [top, bottom] = range("y");
  const span = between(size / MAX_ZOOM, Math.max(right - left, bottom - top) / (1 - (2 * margin) / size), size);
  const room = span / 2 - (margin * span) / size;
  // Never past the edge of the picture, where there is nothing to see.
  const center = (low: number, value: number, high: number) => between(span / 2, between(high - room, value, low + room), size - span / 2);
  return { x: center(left, bomb.x, right), y: center(top, bomb.y, bottom), span };
}

/** Moves a view towards another one. `part` is 1 to get there at once. */
export const easeView = (from: RadarView, to: RadarView, part: number): RadarView => ({
  x: from.x + (to.x - from.x) * part,
  y: from.y + (to.y - from.y) * part,
  span: from.span + (to.span - from.span) * part,
});
