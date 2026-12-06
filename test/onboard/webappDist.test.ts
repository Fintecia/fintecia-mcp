import { existsSync } from "node:fs";
import { join } from "node:path";
import { bundledWebappDist } from "../../src/webappDist.js";
import { tryServeStatic } from "../../src/onboard/static.js";

describe("bundledWebappDist", () => {
  it("apunta al build web in-repo (webapp/dist)", () => {
    expect(bundledWebappDist().endsWith(join("webapp", "dist"))).toBe(true);
  });

  it("sirve index.html cuando la seed está presente", async () => {
    const dist = bundledWebappDist();
    if (!existsSync(join(dist, "index.html"))) {
      // Sin seed (p.ej. CI sin webapp) el test no puede verificar el serving.
      return;
    }
    let served = false;
    let body = "";
    const res = {
      writeHead: () => {},
      end: (chunk: Buffer | string) => {
        served = true;
        body = typeof chunk === "string" ? chunk : chunk.toString();
      },
    } as unknown as import("node:http").ServerResponse;
    const ok = await tryServeStatic(dist, "/", res);
    expect(ok).toBe(true);
    expect(served).toBe(true);
    expect(body).toContain("<!DOCTYPE html>");
  });
});
