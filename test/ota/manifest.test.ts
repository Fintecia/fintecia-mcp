import { describe, expect, it } from "bun:test";
import { fetchWebappManifest } from "../../src/ota/manifest.js";

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

describe("fetchWebappManifest", () => {
  it("devuelve null si el fetch lanza", async () => {
    const fn = (async () => {
      throw new Error("red");
    }) as typeof fetch;
    expect(await fetchWebappManifest("http://x", fn)).toBeNull();
  });

  it("devuelve null si el shape es inválido", async () => {
    const fn = (async () => json({ version: 1, sha256: "a" })) as typeof fetch;
    expect(await fetchWebappManifest("http://x", fn)).toBeNull();
  });

  it("devuelve el manifest si el shape es válido", async () => {
    const fn = (async () =>
      json({ version: "1.2.3", sha256: "abc", url: "http://x/tar" })) as typeof fetch;
    expect(await fetchWebappManifest("http://x", fn)).toEqual({
      version: "1.2.3",
      sha256: "abc",
      url: "http://x/tar",
    });
  });
});
