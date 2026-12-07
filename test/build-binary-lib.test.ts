import { describe, expect, it } from "bun:test";
import { failFastMissingSeed } from "../scripts/build-binary-lib.js";

describe("failFastMissingSeed", () => {
  it("falla en release (requireSeed=1) si no hay seed", () => {
    expect(failFastMissingSeed("1", false)).toBe(true);
  });

  it("no falla en release si la seed existe", () => {
    expect(failFastMissingSeed("1", true)).toBe(false);
  });

  it("no falla en build local sin la var de release", () => {
    expect(failFastMissingSeed(undefined, false)).toBe(false);
    expect(failFastMissingSeed("", false)).toBe(false);
  });

  it("solo el valor exacto '1' activa el fail-fast", () => {
    expect(failFastMissingSeed("0", false)).toBe(false);
    expect(failFastMissingSeed("true", false)).toBe(false);
  });
});
