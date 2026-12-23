import { createAutoDownloadTrigger } from "../src/sat/autoDownloadTrigger.js";
import { InMemoryFielProvider } from "../src/sat/fielProvider.js";
import type { AutoDownloadDeps, RunDownload } from "../src/sat/autoDownloadTrigger.js";
import type { JobStore, NewJobInput, DownloadJob } from "../src/sat/jobs.js";

function recordingJobStore(): { store: JobStore; created: NewJobInput[] } {
  const created: NewJobInput[] = [];
  const store: JobStore = {
    create: (input) => {
      created.push(input);
      return {
        jobId: `job-${created.length}`,
        status: "running",
        phase: "autentica",
        ...input,
        startedAt: new Date().toISOString(),
      } as DownloadJob;
    },
    get: () => undefined,
    update: () => undefined,
    lastCompleted: () => undefined,
    recent: () => [],
  };
  return { store, created };
}

describe("createAutoDownloadTrigger (mcp #21)", () => {
  it("no descarga sin sesión", async () => {
    const { store, created } = recordingJobStore();
    const deps: AutoDownloadDeps = {
      getAuthToken: async () => null,
      listEfirmas: async () => [{ rfc: "AAA010101AAA", hasPassword: true }],
      jobStore: store,
    };
    const runDownload: RunDownload = async () => {};
    await createAutoDownloadTrigger(deps, runDownload)();
    expect(created).toHaveLength(0);
  });

  it("descarga solo las e-firmas con contraseña en el keyring", async () => {
    const { store, created } = recordingJobStore();
    const fielProvider = new InMemoryFielProvider();
    fielProvider.set("AAA010101AAA", { cer: "cer", key: "key", password: "pass" });

    const runs: string[] = [];
    const runDownload: RunDownload = async (_job, _material, args) => {
      runs.push(args.rfc);
    };

    const deps: AutoDownloadDeps = {
      getAuthToken: async () => "token",
      listEfirmas: async () => [
        { rfc: "AAA010101AAA", hasPassword: true },
        { rfc: "BBB010101BBB", hasPassword: false },
      ],
      fielProvider,
      jobStore: store,
    };

    await createAutoDownloadTrigger(deps, runDownload)();

    expect(created).toHaveLength(1);
    expect(created[0].rfc).toBe("AAA010101AAA");
    expect(created[0].tipo).toBe("ambos");
    expect(runs).toEqual(["AAA010101AAA"]);
  });

  it("ejecuta afterTick al final del tick (FEP #251 T2)", async () => {
    const { store } = recordingJobStore();
    const fielProvider = new InMemoryFielProvider();
    fielProvider.set("AAA010101AAA", { cer: "cer", key: "key", password: "pass" });

    const order: string[] = [];
    const runDownload: RunDownload = async () => {
      order.push("download");
    };

    const deps: AutoDownloadDeps = {
      getAuthToken: async () => "token",
      listEfirmas: async () => [{ rfc: "AAA010101AAA", hasPassword: true }],
      fielProvider,
      jobStore: store,
    };

    await createAutoDownloadTrigger(deps, runDownload, {
      afterTick: async () => {
        order.push("afterTick");
      },
    })();

    expect(order).toEqual(["download", "afterTick"]);
  });

  it("no llama afterTick sin sesión (el tick retorna temprano)", async () => {
    const { store } = recordingJobStore();
    const afterTick = async () => {
      throw new Error("afterTick no debe correr sin sesión");
    };

    const deps: AutoDownloadDeps = {
      getAuthToken: async () => null,
      listEfirmas: async () => [{ rfc: "AAA010101AAA", hasPassword: true }],
      jobStore: store,
    };

    await createAutoDownloadTrigger(deps, async () => {}, { afterTick })();
  });
});
