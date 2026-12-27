/**
 * How a six-wheeled rover turns on the spot.
 *
 * Every wheel has to run along a circle around the rover's middle, so the
 * corner wheels steer until they point along that circle, and the two sides
 * roll in opposite directions. Worked out here, away from the drawing, so the
 * wheels on screen never skid.
 *
 * x is forward, z is to the rover's right, and angles are about the vertical.
 */
export interface WheelTurn {
  /** Which way the wheel points, in radians from straight ahead. */
  steer: number;
  /** Distance it rolls forward per radian the rover turns; negative is back. */
  rollPerRadian: number;
}

export function wheelTurn(x: number, z: number): WheelTurn {
  const radius = Math.hypot(x, z);
  const side = z >= 0 ? 1 : -1;
  return { steer: Math.atan2(side * x, side * z), rollPerRadian: side * radius };
}
