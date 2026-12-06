import { beforeEach, describe, expect, it, jest } from "bun:test";
import { parsePremiumRfc, premiumUnlock } from "../../src/onboard/premium.js";
import type { FielMaterial } from "../../src/sat/fielProvider.js";

const MATERIAL: FielMaterial = { cer: "CER_PEM", key: "KEY_PEM", password: "" };

describe("parsePremiumRfc", () => {
  it("normaliza (trim + uppercase) un RFC válido de 13 (PF)", () => {
    expect(parsePremiumRfc({ rfc: " abc831011xyz " })).toBe("ABC831011XYZ");
  });

  it("acepta RFC de 12 (PM)", () => {
    expect(parsePremiumRfc({ rfc: "ABC831011XYZ" })).toBe("ABC831011XYZ");
  });

  it("lanza invalid rfc ante vacío / no string / corto", () => {
    expect(() => parsePremiumRfc({})).toThrow(/invalid rfc/);
    expect(() => parsePremiumRfc({ rfc: 123 })).toThrow(/invalid rfc/);
    expect(() => parsePremiumRfc({ rfc: "ABC123" })).toThrow(/invalid rfc/);
    expect(() => parsePremiumRfc(null)).toThrow(/invalid rfc/);
  });
});

describe("premiumUnlock", () => {
  const deps = {
    getNonce: jest.fn(),
    loadFiel: jest.fn(),
    sign: jest.fn(),
    verify: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("flujo feliz: nonce → firma → verify, passthrough del status/body", async () => {
    deps.getNonce.mockResolvedValue({ ok: true, status: 200, nonce: "nonce-123" });
    deps.loadFiel.mockResolvedValue(MATERIAL);
    deps.sign.mockReturnValue("firma-b64");
    deps.verify.mockResolvedValue({ status: 200, body: { ok: true, premium: true, rfc: "ABC831011XYZ" } });

    const result = await premiumUnlock("ABC831011XYZ", deps);

    expect(result).toEqual({ status: 200, body: { ok: true, premium: true, rfc: "ABC831011XYZ" } });
    expect(deps.sign).toHaveBeenCalledWith("nonce-123", MATERIAL);
    expect(deps.verify).toHaveBeenCalledWith({
      nonce: "nonce-123",
      firmaBase64: "firma-b64",
      cerBase64: "CER_PEM",
    });
  });

  it("reto fallido → passthrough del status con error 'reto failed'", async () => {
    deps.getNonce.mockResolvedValue({ ok: false, status: 502 });
    const result = await premiumUnlock("ABC831011XYZ", deps);
    expect(result).toEqual({ status: 502, body: { ok: false, error: "reto failed" } });
    expect(deps.loadFiel).not.toHaveBeenCalled();
    expect(deps.sign).not.toHaveBeenCalled();
  });

  it("sin e-firma local → 404", async () => {
    deps.getNonce.mockResolvedValue({ ok: true, status: 200, nonce: "nonce-123" });
    deps.loadFiel.mockResolvedValue(null);
    const result = await premiumUnlock("ABC831011XYZ", deps);
    expect(result.status).toBe(404);
    expect(deps.sign).not.toHaveBeenCalled();
    expect(deps.verify).not.toHaveBeenCalled();
  });
});
