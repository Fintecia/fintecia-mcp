import { describe, expect, it } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Aislar el home: config.ts + los stores de archivo derivan de os.homedir().
// Sin esto, `createAutoDownloadController` leería la config real del usuario y
// podría arrancar un loop real (setInterval + descarga inmediata) en el test.
const tmpHome = mkdtempSync(path.join(tmpdir(), "fintecia-ctrl-home-"));
process.env.HOME = tmpHome;

// Dynamic import tras setear HOME (config.ts resuelve os.homedir() al cargar).
// Bun carga fiel/fiel.js (nodecfdi ESM) nativamente — no hace falta mock.
const { createAutoDownloadController } = await import("../src/handlers.js");
const { InMemoryJobStore } = await import("../src/sat/jobs.js");
const { InMemoryFielProvider } = await import("../src/sat/fielProvider.js");

describe("createAutoDownloadController (issue #257)", () => {
  it("getStatus reflects the shared jobStore", () => {
    const jobStore = new InMemoryJobStore();
    const done = jobStore.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "AAA010101AAA" });
    jobStore.update(done.jobId, {
      status: "completed",
      finishedAt: new Date().toISOString(),
      itemCount: 3,
    });
    const controller = createAutoDownloadController({ jobStore });
    const status = controller.getStatus();
    expect(status.state).toBe("idle");
    expect(status.lastRun?.jobId).toBe(done.jobId);
    expect(status.lastRun?.itemCount).toBe(3);
  });

  it("runNow without session is a no-op (no jobs created)", async () => {
    const jobStore = new InMemoryJobStore();
    const controller = createAutoDownloadController({
      jobStore,
      getAuthToken: async () => null,
      listEfirmas: async () => [{ rfc: "AAA010101AAA", hasPassword: true }],
    });
    await controller.runNow();
    expect(controller.getStatus().state).toBe("idle");
    expect(jobStore.recent()).toHaveLength(0);
  });

  it("runNow(rfc) downloads just that RFC and records the run", async () => {
    const jobStore = new InMemoryJobStore();
    const fielProvider = new InMemoryFielProvider();
    fielProvider.set("AAA010101AAA", { cer: "cer", key: "key", password: "pass" });
    const controller = createAutoDownloadController({
      jobStore,
      fielProvider,
      getAuthToken: async () => "token",
      listEfirmas: async () => [{ rfc: "AAA010101AAA", hasPassword: true }],
      // Sin estos dos, runDownloadJob lazy-importa nodecfdi y escribe en el
      // disco real. El client devuelve [] → el job se completa con 0 facturas.
      descargaClient: { descargar: async () => [] },
      artifactStore: {
        save: async () => "",
        has: async () => false,
        load: async () => [],
        remove: async () => {},
      },
    });

    await controller.runNow("aaa010101aaa");

    // runDownloadJob es fire-and-forget; dejá asentar la cola de microtasks.
    await new Promise((r) => setTimeout(r, 10));

    const status = controller.getStatus();
    expect(status.state).toBe("idle");
    expect(status.lastRun?.rfc).toBe("AAA010101AAA");
    expect(status.lastRun?.itemCount).toBe(0);
    expect(status.lastRun?.status).toBe("completed");
  });
});
