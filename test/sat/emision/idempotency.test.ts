import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { FileIdempotencyStore } from "../../../src/sat/emision/idempotency.js";

describe("FileIdempotencyStore", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "idem-"));
    file = path.join(dir, "idem.json");
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("guarda y recupera un record por key", async () => {
    const store = new FileIdempotencyStore(file);
    expect(await store.get("k1")).toBeNull();
    await store.set("k1", { uuid: "u1", total: 100 });
    expect(await store.get("k1")).toEqual({ uuid: "u1", total: 100 });
  });

  it("persiste entre instancias (archivo)", async () => {
    await new FileIdempotencyStore(file).set("k1", { uuid: "u1", total: 100 });
    expect(await new FileIdempotencyStore(file).get("k1")).toEqual({
      uuid: "u1",
      total: 100,
    });
  });

  it("un key inexistente devuelve null", async () => {
    expect(await new FileIdempotencyStore(file).get("nope")).toBeNull();
  });
});
