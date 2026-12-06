import { beforeEach, describe, expect, it, jest } from "bun:test";
import { premiumUnlockRoute } from "../../src/onboard/routes.js";

describe("premiumUnlockRoute — contrato HTTP", () => {
  const deps = {
    idToken: "id-token-1" as string | null,
    limiterAllow: jest.fn(),
    readBody: jest.fn(),
    unlock: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    deps.idToken = "id-token-1";
    deps.limiterAllow.mockReturnValue(true);
    deps.readBody.mockResolvedValue('{"rfc":"ABC831011XYZ"}');
    deps.unlock.mockResolvedValue({ status: 200, body: { ok: true, premium: true } });
  });

  it("sin sesión → 401 antes de cualquier I/O", async () => {
    deps.idToken = null;
    const result = await premiumUnlockRoute(deps);
    expect(result.status).toBe(401);
    expect(deps.limiterAllow).not.toHaveBeenCalled();
    expect(deps.readBody).not.toHaveBeenCalled();
    expect(deps.unlock).not.toHaveBeenCalled();
  });

  it("rate limit agotado → 429", async () => {
    deps.limiterAllow.mockReturnValue(false);
    const result = await premiumUnlockRoute(deps);
    expect(result.status).toBe(429);
    expect(deps.readBody).not.toHaveBeenCalled();
    expect(deps.unlock).not.toHaveBeenCalled();
  });

  it("body malformado (JSON) → 400", async () => {
    deps.readBody.mockResolvedValue("not-json");
    const result = await premiumUnlockRoute(deps);
    expect(result.status).toBe(400);
    expect(deps.unlock).not.toHaveBeenCalled();
  });

  it("RFC inválido → 400", async () => {
    deps.readBody.mockResolvedValue('{"rfc":"ABC123"}');
    const result = await premiumUnlockRoute(deps);
    expect(result.status).toBe(400);
    expect(deps.unlock).not.toHaveBeenCalled();
  });

  it("flujo feliz: parsea el RFC y delega a unlock", async () => {
    const result = await premiumUnlockRoute(deps);
    expect(result).toEqual({ status: 200, body: { ok: true, premium: true } });
    expect(deps.unlock).toHaveBeenCalledWith("ABC831011XYZ");
  });

  it("fallo de I/O (unlock lanza) → 500 opaco", async () => {
    deps.unlock.mockRejectedValue(new Error("backend down"));
    const result = await premiumUnlockRoute(deps);
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ ok: false, error: "premium unlock failed" });
  });
});
