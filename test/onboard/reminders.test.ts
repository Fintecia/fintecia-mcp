import { beforeEach, describe, expect, it, jest } from "bun:test";
import { remindersRoute } from "../../src/onboard/routes.js";

describe("remindersRoute — contrato HTTP", () => {
  const deps = {
    idToken: "id-token-1" as string | null,
    limiterAllow: jest.fn(),
    readBody: jest.fn(),
    forward: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    deps.idToken = "id-token-1";
    deps.limiterAllow.mockReturnValue(true);
    deps.readBody.mockResolvedValue('{"taxpayerRfc":"ABC831011XYZ"}');
    deps.forward.mockResolvedValue({ status: 200, body: [{ id: "r1" }] });
  });

  it("sin sesión → 401 antes de reenviar", async () => {
    deps.idToken = null;
    const result = await remindersRoute(deps);
    expect(result.status).toBe(401);
    expect(deps.limiterAllow).not.toHaveBeenCalled();
    expect(deps.readBody).not.toHaveBeenCalled();
    expect(deps.forward).not.toHaveBeenCalled();
  });

  it("rate limit agotado → 429", async () => {
    deps.limiterAllow.mockReturnValue(false);
    const result = await remindersRoute(deps);
    expect(result.status).toBe(429);
    expect(deps.readBody).not.toHaveBeenCalled();
    expect(deps.forward).not.toHaveBeenCalled();
  });

  it("flujo feliz: reenvía con el ID token y pasa status/body", async () => {
    const result = await remindersRoute(deps);
    expect(result).toEqual({ status: 200, body: [{ id: "r1" }] });
    expect(deps.forward).toHaveBeenCalledWith("id-token-1", '{"taxpayerRfc":"ABC831011XYZ"}');
  });

  it("passthrough del status del upstream (p.ej. 404)", async () => {
    deps.forward.mockResolvedValue({ status: 404, body: { error: "taxpayer not found" } });
    const result = await remindersRoute(deps);
    expect(result.status).toBe(404);
  });

  it("fallo de I/O (forward lanza) → 500 opaco", async () => {
    deps.forward.mockRejectedValue(new Error("upstream down"));
    const result = await remindersRoute(deps);
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ ok: false, error: "reminders proxy failed" });
  });
});
