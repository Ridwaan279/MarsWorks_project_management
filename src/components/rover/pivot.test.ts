import { describe, expect, it } from "vitest";
import { wheelTurn } from "./pivot";

describe("turning on the spot", () => {
  it.each([[0.5, 0.45], [0.5, -0.45], [-0.5, 0.45], [-0.5, -0.45], [0, 0.45], [0, -0.45]])(
    "rolls the wheel at (%d, %d) exactly along its circle",
    (x, z) => {
      const { steer, rollPerRadian } = wheelTurn(x, z);
      // Where the wheel rolls to, against where the turning body carries it.
      expect(Math.cos(steer) * rollPerRadian).toBeCloseTo(z);
      expect(-Math.sin(steer) * rollPerRadian).toBeCloseTo(-x);
      // No wheel steers past a quarter turn: it reverses instead.
      expect(Math.abs(steer)).toBeLessThan(Math.PI / 2);
    },
  );
});
