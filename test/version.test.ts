import { readFileSync } from "node:fs";
import { resolveVersion, isBinaryBuild } from "../src/version.js";

const pkgVersion = (
  JSON.parse(readFileSync("package.json", "utf8")) as { version: string }
).version;

describe("resolveVersion", () => {
  test("returns the injected build version when provided", () => {
    expect(resolveVersion("9.9.9")).toBe("9.9.9");
  });

  test("falls back to package.json when no build version is injected", () => {
    expect(resolveVersion()).toBe(pkgVersion);
  });

  test("falls back to package.json for an empty build version", () => {
    expect(resolveVersion("")).toBe(pkgVersion);
  });
});

describe("isBinaryBuild", () => {
  test("is false in the dev/test build (no define injected)", () => {
    expect(isBinaryBuild()).toBe(false);
  });
});
