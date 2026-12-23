import { InMemoryJobStore, summarizeDownloadStatus } from "../../src/sat/jobs.js";

describe("InMemoryJobStore", () => {
  test("creates and gets a running job", () => {
    const store = new InMemoryJobStore();
    const job = store.create({
      tipo: "emitidos",
      desde: "2026-01-01",
      hasta: "2026-01-31",
      rfc: "AAA010101AAA",
    });
    expect(job.jobId).toBeTruthy();
    expect(job.status).toBe("running");
    expect(job.phase).toBe("autentica");
    expect(job.rfc).toBe("AAA010101AAA");
    expect(store.get(job.jobId)).toEqual(job);
  });

  test("updates a job by id", () => {
    const store = new InMemoryJobStore();
    const job = store.create({ tipo: "emitidos", desde: "1", hasta: "2", rfc: "A" });
    const updated = store.update(job.jobId, {
      status: "completed",
      phase: "upload",
      result: { accepted: 1, rejected: 0, cfdiCount: 1 },
    });
    expect(updated?.status).toBe("completed");
    expect(store.get(job.jobId)?.result?.accepted).toBe(1);
  });

  test("update returns undefined for an unknown id", () => {
    expect(new InMemoryJobStore().update("nope", { status: "completed" })).toBeUndefined();
  });

  test("lastCompleted returns the most recent completed job", () => {
    const store = new InMemoryJobStore();
    const a = store.create({ tipo: "emitidos", desde: "1", hasta: "2", rfc: "A" });
    const b = store.create({ tipo: "recibidos", desde: "1", hasta: "2", rfc: "B" });
    store.update(a.jobId, { status: "completed" });
    expect(store.lastCompleted()?.jobId).toBe(a.jobId);
    store.update(b.jobId, { status: "completed" });
    expect(store.lastCompleted()?.jobId).toBe(b.jobId);
  });

  test("lastCompleted skips failed jobs", () => {
    const store = new InMemoryJobStore();
    const a = store.create({ tipo: "emitidos", desde: "1", hasta: "2", rfc: "A" });
    store.update(a.jobId, { status: "failed" });
    expect(store.lastCompleted()).toBeUndefined();
  });

  test("get returns undefined for an unknown id", () => {
    expect(new InMemoryJobStore().get("nope")).toBeUndefined();
  });

  test("recent returns most recent first, limited", () => {
    const store = new InMemoryJobStore();
    const a = store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "A" });
    const b = store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "B" });
    const c = store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "C" });
    expect(store.recent().map((j) => j.jobId)).toEqual([c.jobId, b.jobId, a.jobId]);
    expect(store.recent(2).map((j) => j.jobId)).toEqual([c.jobId, b.jobId]);
  });

  test("recent skips ids removed from the map", () => {
    const store = new InMemoryJobStore();
    store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "A" });
    expect(store.recent()).toHaveLength(1);
  });
});

describe("summarizeDownloadStatus (issue #257)", () => {
  test("idle + empty history when no jobs", () => {
    const status = summarizeDownloadStatus([]);
    expect(status.state).toBe("idle");
    expect(status.lastRun).toBeNull();
    expect(status.history).toEqual([]);
  });

  test("running when any job is still running", () => {
    const store = new InMemoryJobStore();
    store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "A" });
    const status = summarizeDownloadStatus(store.recent());
    expect(status.state).toBe("running");
    expect(status.lastRun).toBeNull();
  });

  test("runningPhase exposes the in-flight phase (running vs processing)", () => {
    const store = new InMemoryJobStore();
    const job = store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "A" });
    expect(summarizeDownloadStatus(store.recent()).runningPhase).toBe("autentica");
    store.update(job.jobId, { phase: "upload" });
    const status = summarizeDownloadStatus(store.recent());
    expect(status.runningPhase).toBe("upload");
    expect(status.history[0].phase).toBe("upload");
    store.update(job.jobId, { status: "completed" });
    expect(summarizeDownloadStatus(store.recent()).runningPhase).toBeNull();
  });

  test("lastRun surfaces the most recent finished run with itemCount", () => {
    const store = new InMemoryJobStore();
    const done = store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "A" });
    store.update(done.jobId, {
      status: "completed",
      finishedAt: "2026-12-21T10:00:00.000Z",
      itemCount: 42,
      result: { accepted: 42, rejected: 0, cfdiCount: 42 },
    });
    const running = store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "B" });
    const status = summarizeDownloadStatus(store.recent());
    expect(status.state).toBe("running");
    expect(status.lastRun?.jobId).toBe(done.jobId);
    expect(status.lastRun?.status).toBe("completed");
    expect(status.lastRun?.itemCount).toBe(42);
    expect(status.lastRun?.finishedAt).toBe("2026-12-21T10:00:00.000Z");
    expect(status.lastRun?.requestKey).toBe("A_1_2");
    expect(status.history.map((h) => h.jobId)).toEqual([running.jobId, done.jobId]);
  });

  test("failed run surfaces its error and itemCount 0", () => {
    const store = new InMemoryJobStore();
    const job = store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "A" });
    store.update(job.jobId, {
      status: "failed",
      error: "boom",
      finishedAt: "2026-12-21T10:00:00.000Z",
    });
    const status = summarizeDownloadStatus(store.recent());
    expect(status.state).toBe("idle");
    expect(status.lastRun?.status).toBe("failed");
    expect(status.lastRun?.error).toBe("boom");
    expect(status.lastRun?.itemCount).toBe(0);
  });

  test("itemCount falls back to result.cfdiCount (back-compat)", () => {
    const store = new InMemoryJobStore();
    const job = store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: "A" });
    store.update(job.jobId, {
      status: "completed",
      result: { accepted: 7, rejected: 1, cfdiCount: 7 },
    });
    const status = summarizeDownloadStatus(store.recent());
    expect(status.lastRun?.itemCount).toBe(7);
  });

  test("history is limited to the requested size", () => {
    const store = new InMemoryJobStore();
    for (let i = 0; i < 10; i++) {
      const j = store.create({ tipo: "ambos", desde: "1", hasta: "2", rfc: `R${i}` });
      store.update(j.jobId, { status: "completed", itemCount: i });
    }
    const status = summarizeDownloadStatus(store.recent(10), 3);
    expect(status.history).toHaveLength(3);
    expect(status.history[0].itemCount).toBe(9);
  });
});
