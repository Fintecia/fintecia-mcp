import { PacTimbreRouter } from "../../../src/sat/timbre/router.js";
import type {
  PacHealth,
  PacTimbrePort,
  PacTimbreResult,
} from "../../../src/sat/timbre/types.js";

function mockPac(
  overrides: Partial<PacTimbrePort> & { name: string; costPerTimbre: number },
): PacTimbrePort {
  return {
    ping: async (): Promise<PacHealth> => ({
      healthy: true,
      latencyMs: 10,
      checkedAt: new Date(),
    }),
    stamp: async (): Promise<PacTimbreResult> => ({
      uuid: "uuid",
      xmlTimbrado: "<xml/>",
    }),
    ...overrides,
  };
}

describe("PacTimbreRouter (salud + costo + fallback)", () => {
  it("elige el PAC saludable más barato", async () => {
    const calls: string[] = [];
    const caro = mockPac({
      name: "caro",
      costPerTimbre: 10,
      stamp: async () => ({ uuid: "caro", xmlTimbrado: "x" }),
    });
    const barato = mockPac({
      name: "barato",
      costPerTimbre: 5,
      stamp: async () => {
        calls.push("barato");
        return { uuid: "barato", xmlTimbrado: "x" };
      },
    });
    const router = new PacTimbreRouter([caro, barato]);
    const result = await router.stamp("<xml/>");
    expect(result.uuid).toBe("barato");
    expect(calls).toEqual(["barato"]);
  });

  it("prefiere un PAC saludable aunque sea más caro", async () => {
    const calls: string[] = [];
    const caido = mockPac({
      name: "caido",
      costPerTimbre: 5,
      ping: async () => ({ healthy: false, latencyMs: null, checkedAt: new Date() }),
      stamp: async () => {
        calls.push("caido");
        return { uuid: "caido", xmlTimbrado: "x" };
      },
    });
    const sano = mockPac({
      name: "sano",
      costPerTimbre: 20,
      stamp: async () => {
        calls.push("sano");
        return { uuid: "sano", xmlTimbrado: "x" };
      },
    });
    const router = new PacTimbreRouter([caido, sano]);
    await router.stamp("<xml/>");
    expect(calls).toEqual(["sano"]);
  });

  it("hace failover al siguiente PAC si el primero falla al timbrar", async () => {
    const calls: string[] = [];
    const falla = mockPac({
      name: "falla",
      costPerTimbre: 5,
      stamp: async () => {
        calls.push("falla");
        throw new Error("500 del proveedor");
      },
    });
    const ok = mockPac({
      name: "ok",
      costPerTimbre: 10,
      stamp: async () => {
        calls.push("ok");
        return { uuid: "ok", xmlTimbrado: "x" };
      },
    });
    const router = new PacTimbreRouter([falla, ok]);
    const result = await router.stamp("<xml/>");
    expect(result.uuid).toBe("ok");
    expect(calls).toEqual(["falla", "ok"]);
  });

  it("lanza si TODOS los PAC fallan", async () => {
    const a = mockPac({
      name: "a",
      costPerTimbre: 5,
      stamp: async () => {
        throw new Error("falló a");
      },
    });
    const b = mockPac({
      name: "b",
      costPerTimbre: 10,
      stamp: async () => {
        throw new Error("falló b");
      },
    });
    const router = new PacTimbreRouter([a, b]);
    await expect(router.stamp("<xml/>")).rejects.toThrow(/todos los PAC/);
  });

  it("degrada a no-saludable si el ping lanza (no rompe el orden)", async () => {
    const lanza = mockPac({
      name: "lanza",
      costPerTimbre: 1,
      ping: async () => {
        throw new Error("red caída");
      },
    });
    const sano = mockPac({ name: "sano", costPerTimbre: 30 });
    const router = new PacTimbreRouter([lanza, sano]);
    const result = await router.stamp("<xml/>");
    expect(result.uuid).toBe("uuid"); // solo sano timbra
  });

  it("lanza si no hay PACs", () => {
    expect(() => new PacTimbreRouter([])).toThrow(/al menos un PAC/);
  });
});
