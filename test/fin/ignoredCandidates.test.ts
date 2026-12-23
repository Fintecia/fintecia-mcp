import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FileIgnoredCandidatesStore } from "../../src/fin/ignoredCandidates";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "ignored-cand-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("FileIgnoredCandidatesStore", () => {
  test("list devuelve vacío cuando no hay archivo", async () => {
    const store = new FileIgnoredCandidatesStore(path.join(dir, "ignored.json"));
    expect(await store.list()).toEqual(new Set());
  });

  test("add normaliza a upper y persiste", async () => {
    const store = new FileIgnoredCandidatesStore(path.join(dir, "ignored.json"));
    await store.add("aaa010101aaa");
    expect(await store.list()).toEqual(new Set(["AAA010101AAA"]));
  });

  test("add no duplica RFCs ya ignorados (case-insensitive)", async () => {
    const store = new FileIgnoredCandidatesStore(path.join(dir, "ignored.json"));
    await store.add("AAA010101AAA");
    await store.add("aaa010101aaa");
    expect(await store.list()).toEqual(new Set(["AAA010101AAA"]));
  });

  test("list normaliza a upper lo ya persistido en minúscula", async () => {
    const store = new FileIgnoredCandidatesStore(path.join(dir, "ignored.json"));
    await store.add("bbb010101bbb");
    const s = await store.list();
    expect(s.has("BBB010101BBB")).toBe(true);
    expect(s.has("bbb010101bbb")).toBe(false);
  });

  test("add ignora RFCs vacíos o solo espacios", async () => {
    const store = new FileIgnoredCandidatesStore(path.join(dir, "ignored.json"));
    await store.add("   ");
    await store.add("");
    expect(await store.list()).toEqual(new Set());
  });
});
