import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { sha256, extractTarball } from "../../src/ota/download.js";

type ExecFileFn = (
  cmd: string,
  args: string[],
  cb: (err: Error | null) => void,
) => unknown;

describe("sha256", () => {
  it("calcula el hash correcto", () => {
    const buf = Buffer.from("hola-ota");
    expect(sha256(buf)).toBe(createHash("sha256").update(buf).digest("hex"));
  });
});

describe("extractTarball", () => {
  it("invoca tar con -xzf y -C <dest>", async () => {
    let cmd = "";
    let args: string[] = [];
    const fn: ExecFileFn = (c, a, cb) => {
      cmd = c;
      args = a;
      cb(null);
    };
    await extractTarball(Buffer.from("tarball"), "/tmp/dest", fn as never);
    expect(cmd).toBe("tar");
    expect(args[0]).toBe("-xzf");
    expect(args[2]).toBe("-C");
    expect(args[3]).toBe("/tmp/dest");
  });

  it("propaga el error de tar", async () => {
    const fn: ExecFileFn = (_c, _a, cb) => cb(new Error("tar roto"));
    await expect(
      extractTarball(Buffer.from("x"), "/tmp/dest", fn as never),
    ).rejects.toThrow("tar roto");
  });
});
