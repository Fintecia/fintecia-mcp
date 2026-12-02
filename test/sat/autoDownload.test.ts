import {
  readAutoDownloadConfig,
  startAutoDownload,
} from "../../src/sat/autoDownload.js";

describe("readAutoDownloadConfig", () => {
  it("está off por defecto", () => {
    expect(readAutoDownloadConfig({}).enabled).toBe(false);
  });

  it("se activa con FINTECIA_AUTO_DOWNLOAD=1 o true", () => {
    expect(readAutoDownloadConfig({ FINTECIA_AUTO_DOWNLOAD: "1" }).enabled).toBe(true);
    expect(readAutoDownloadConfig({ FINTECIA_AUTO_DOWNLOAD: "true" }).enabled).toBe(true);
    expect(readAutoDownloadConfig({ FINTECIA_AUTO_DOWNLOAD: "0" }).enabled).toBe(false);
  });

  it("lee la frecuencia (horas) y usa 24 por defecto", () => {
    expect(readAutoDownloadConfig({ FINTECIA_AUTO_DOWNLOAD: "1" }).frequencyHours).toBe(24);
    expect(
      readAutoDownloadConfig({
        FINTECIA_AUTO_DOWNLOAD: "1",
        FINTECIA_AUTO_DOWNLOAD_INTERVAL_HOURS: "12",
      }).frequencyHours,
    ).toBe(12);
    // Inválida → default 24.
    expect(
      readAutoDownloadConfig({
        FINTECIA_AUTO_DOWNLOAD: "1",
        FINTECIA_AUTO_DOWNLOAD_INTERVAL_HOURS: "abc",
      }).frequencyHours,
    ).toBe(24);
  });
});

describe("startAutoDownload", () => {
  it("devuelve null si está desactivada", () => {
    expect(startAutoDownload({ enabled: false, frequencyHours: 24 }, async () => {})).toBeNull();
  });

  it("arranca el loop con el intervalo correcto y stop lo detiene", () => {
    let callback: (() => void) | null = null;
    let intervalMs = 0;
    const timers = new Set<unknown>();
    const setIntervalFn = ((cb: () => void, ms: number) => {
      callback = cb;
      intervalMs = ms;
      const t = { id: timers.size };
      timers.add(t);
      return t as unknown as ReturnType<typeof setInterval>;
    }) as typeof setInterval;
    const clearIntervalFn = ((t: unknown) => {
      timers.delete(t);
    }) as typeof clearInterval;

    const loop = startAutoDownload(
      { enabled: true, frequencyHours: 6 },
      async () => {},
      { setIntervalFn, clearIntervalFn },
    );

    expect(loop).not.toBeNull();
    expect(intervalMs).toBe(6 * 60 * 60 * 1000);
    expect(callback).not.toBeNull();

    loop!.stop();
    expect(timers.size).toBe(0);
  });
});
