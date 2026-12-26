import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHandlers } from "../../src/handlers.js";
import type { AutoDownloadController } from "../../src/handlers.js";
import type { AutoDownloadSettings } from "../../src/config.js";

jest.mock("../../src/fiel/fiel.js", () => ({
  extractRazonSocial: () => null,
}));

function text(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content[0].text;
}

function makeController(overrides: Partial<AutoDownloadController> = {}): AutoDownloadController {
  return {
    getSettings: () => ({ frequencyHours: 24, enabledRfcs: [] }),
    apply: (s: AutoDownloadSettings) => s,
    stop: () => {},
    runNow: async () => {},
    getStatus: () => ({ state: "idle", runningPhase: null, lastRun: null, history: [] }),
    ...overrides,
  };
}

describe("fintecia_auto_download handler (dispatch tool)", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "autodl-handler-"));
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function makeHandlers(controller: AutoDownloadController) {
    return createHandlers({ autoDownload: controller });
  }

  it("run-now dispara el controller y devuelve started", async () => {
    const runNow = jest.fn(async () => {});
    const handlers = makeHandlers(makeController({ runNow: runNow as never }));
    const res = JSON.parse(
      text(await handlers.get("fintecia_auto_download")!({ action: "run-now", rfc: "AAA010101AAA" })),
    );
    expect(res.ok).toBe(true);
    expect(res.started).toBe(true);
    expect(runNow).toHaveBeenCalledWith("AAA010101AAA");
  });

  it("set-enabled aplica y devuelve los settings", async () => {
    const applied: AutoDownloadSettings[] = [];
    const handlers = makeHandlers(
      makeController({ apply: (s) => { applied.push(s); return s; } }),
    );
    const res = JSON.parse(
      text(await handlers.get("fintecia_auto_download")!({ rfc: "AAA010101AAA", enabled: true })),
    );
    expect(res.autoDownload.enabledRfcs).toContain("AAA010101AAA");
    expect(applied).toHaveLength(1);
  });

  it("sin argumentos devuelve los settings actuales", async () => {
    const handlers = makeHandlers(
      makeController({ getSettings: () => ({ frequencyHours: 12, enabledRfcs: [] }) }),
    );
    const res = JSON.parse(text(await handlers.get("fintecia_auto_download")!({})));
    expect(res.autoDownload.frequencyHours).toBe(12);
  });

  it("status devuelve el estado del controller", async () => {
    const handlers = makeHandlers(makeController());
    const res = JSON.parse(
      text(await handlers.get("fintecia_auto_download")!({ action: "status" })),
    );
    expect(res.ok).toBe(true);
    expect(res.status.state).toBe("idle");
  });
});
