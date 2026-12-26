import { describe, expect, it, jest, type Mock } from "bun:test";

// Mock de config para no escribir al `~/.fintecia/config.json` real.
jest.mock("../../src/config.js", () => ({
  readAutoDownloadSettings: () => ({ frequencyHours: 24, enabledRfcs: [] }),
  setAutoDownloadEnabled: (rfc: string, enabled: boolean) => ({
    frequencyHours: 24,
    enabledRfcs: enabled ? [rfc.toUpperCase()] : [],
  }),
  setAutoDownloadFrequency: (hours: number) => ({
    frequencyHours: hours,
    enabledRfcs: [],
  }),
}));

import { autoDownloadAction } from "../../src/sat/autoDownloadAction.js";
import type { AutoDownloadController } from "../../src/handlers.js";
import type { AutoDownloadSettings } from "../../src/config.js";
import type { DownloadStatus } from "../../src/sat/jobs.js";

const STATUS: DownloadStatus = {
  state: "idle",
  runningPhase: null,
  lastRun: null,
  history: [],
};

function makeController(overrides: Partial<AutoDownloadController> = {}): AutoDownloadController {
  return {
    getSettings: () => ({ frequencyHours: 24, enabledRfcs: [] }),
    apply: (s: AutoDownloadSettings) => s,
    stop: () => {},
    runNow: async () => {},
    getStatus: () => STATUS,
    ...overrides,
  };
}

describe("autoDownloadAction (single source tool↔webapp)", () => {
  it("run-now llama runNow del controller y devuelve started", async () => {
    const runNow = jest.fn(async () => {}) as unknown as Mock;
    const controller = makeController({ runNow: runNow as unknown as AutoDownloadController["runNow"] });
    const result = await autoDownloadAction(controller, { action: "run-now", rfc: "AAA010101AAA" });

    expect(result.ok).toBe(true);
    expect(result.started).toBe(true);
    expect(runNow).toHaveBeenCalledWith("AAA010101AAA");
  });

  it("run-now sin controller devuelve error (no lanza)", async () => {
    const result = await autoDownloadAction(null, { action: "run-now" });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/no disponible/);
  });

  it("status devuelve el estado del controller", async () => {
    const controller = makeController();
    const result = await autoDownloadAction(controller, { action: "status" });
    expect(result.ok).toBe(true);
    expect(result.status).toBe(STATUS);
  });

  it("set-enabled aplica y devuelve los settings con el RFC", async () => {
    const applied: AutoDownloadSettings[] = [];
    const controller = makeController({
      apply: (s) => {
        applied.push(s);
        return s;
      },
    });
    const result = await autoDownloadAction(controller, { rfc: "AAA010101AAA", enabled: true });

    expect(result.ok).toBe(true);
    expect(result.autoDownload?.enabledRfcs).toContain("AAA010101AAA");
    expect(applied).toHaveLength(1);
  });

  it("set-frequency aplica y devuelve la frecuencia", async () => {
    const applied: AutoDownloadSettings[] = [];
    const controller = makeController({
      apply: (s) => {
        applied.push(s);
        return s;
      },
    });
    const result = await autoDownloadAction(controller, { frequencyHours: 12 });

    expect(result.autoDownload?.frequencyHours).toBe(12);
    expect(applied).toHaveLength(1);
  });

  it("get prefiere el controller y cae al disco sin controller", async () => {
    const controller = makeController({
      getSettings: () => ({ frequencyHours: 6, enabledRfcs: ["X"] }),
    });
    const con = await autoDownloadAction(controller, {});
    expect(con.autoDownload?.frequencyHours).toBe(6);

    // Sin controller → readAutoDownloadSettings (mock: 24).
    const sin = await autoDownloadAction(null, {});
    expect(sin.ok).toBe(true);
    expect(sin.autoDownload?.frequencyHours).toBe(24);
  });
});
