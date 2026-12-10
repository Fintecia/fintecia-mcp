import { describe, expect, it } from "bun:test";
import { latestOtaCache, resolveWebappDist } from "../../src/ota/resolveDist.js";

describe("latestOtaCache", () => {
  it("elige la versión más alta", () => {
    const listDirs = () => ["1.0.0", "1.1.0", "1.0.5"];
    const isDir = () => true;
    expect(latestOtaCache("/base", isDir, listDirs)).toBe("/base/1.1.0");
  });

  it("ignora dirs que no son semver", () => {
    const listDirs = () => ["basura", "1.0.0", "v1.2.3"];
    const isDir = () => true;
    expect(latestOtaCache("/base", isDir, listDirs)).toBe("/base/1.0.0");
  });

  it("devuelve null si no hay index.html", () => {
    const listDirs = () => ["1.0.0"];
    const isDir = () => false;
    expect(latestOtaCache("/base", isDir, listDirs)).toBeNull();
  });

  it("devuelve null si el dir no se puede listar", () => {
    const listDirs = () => {
      throw new Error("no existe");
    };
    const isDir = () => true;
    expect(latestOtaCache("/base", isDir, listDirs)).toBeNull();
  });
});

describe("resolveWebappDist", () => {
  const clear = () => {
    delete process.env.FINTECIA_WEBAPP_DIST;
    delete process.env.FINTECIA_OTA;
  };

  it("FINTECIA_WEBAPP_DIST siempre gana", () => {
    process.env.FINTECIA_WEBAPP_DIST = "/override";
    expect(resolveWebappDist("/seed")).toBe("/override");
    clear();
  });

  it("FINTECIA_OTA=off devuelve la seed", () => {
    process.env.FINTECIA_OTA = "off";
    expect(resolveWebappDist("/seed")).toBe("/seed");
    clear();
  });
});
