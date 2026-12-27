/**
 * Where the rover sits in whatever space the page gives it.
 *
 * Shared by the 3D scene and the still picture shown while it loads, so the
 * two line up to the pixel. `.rover-poster` in globals.css is the same sum
 * written in CSS, since the picture is placed before any script has run.
 */
export interface Frame {
  /** Pixels to a metre, measured where the rover stands. */
  unit: number;
  /** How far below the middle the rover sits, in pixels. */
  drop: number;
}

/** Metres that must fit: an arm at full reach, and the top of the aerial or stack light. */
export const HALF_WIDTH = 1.12;
export const HALF_HEIGHT = 0.98;

export function frameIn(width: number, height: number): Frame {
  const unit = Math.min(width / 2 / HALF_WIDTH, height / 2 / HALF_HEIGHT);
  // Low in a tall space, leaving the emblem room above.
  const drop = Math.min((height / 2 - HALF_HEIGHT * unit) * 0.35, 0.43 * unit);
  return { unit, drop };
}

/** What the picture covers, in metres either side of the rover's middle. */
export const POSTER = { halfWidth: 2.4, up: 1, down: 1.4 };
