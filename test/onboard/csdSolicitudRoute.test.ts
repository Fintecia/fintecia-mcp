import { describe, expect, it, jest } from "bun:test";
import { csdSolicitudRoute } from "../../src/onboard/routes.js";
import { SinEfirmaError } from "../../src/sat/csd-solicitud/solicitud.js";
import { ErrorCampo } from "../../src/sat/csd-solicitud/generar.js";

describe("csdSolicitudRoute — contrato HTTP (/csd-solicitud)", () => {
  it("200 con el .sdg y la .key guardada", async () => {
    const generar = jest.fn(async () => ({
      sdgBase64: "aGVsbG8=",
      nombreSdg: "CSD_ABC831011XYZ_Matriz.sdg",
      keyGuardada: true,
    }));
    const result = await csdSolicitudRoute({
      readBody: async () =>
        JSON.stringify({ rfc: "abc831011xyz", sucursal: "Matriz", contrasena: "abcdefgh" }),
      generar: generar as never,
    });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      ok: true,
      sdgBase64: "aGVsbG8=",
      nombreSdg: "CSD_ABC831011XYZ_Matriz.sdg",
      keyGuardada: true,
    });
    // El RFC se normaliza a mayúsculas antes de llamar a generar.
    expect(generar).toHaveBeenCalledWith("ABC831011XYZ", "Matriz", "abcdefgh");
  });

  it("body malformado → 400 (no llama a generar)", async () => {
    const generar = jest.fn();
    const result = await csdSolicitudRoute({
      readBody: async () => "no-json",
      generar: generar as never,
    });
    expect(result.status).toBe(400);
    expect(result.body).toEqual({ ok: false, error: "invalid body" });
    expect(generar).not.toHaveBeenCalled();
  });

  it("faltan campos → 400", async () => {
    const result = await csdSolicitudRoute({
      readBody: async () => JSON.stringify({ rfc: "ABC831011XYZ" }),
      generar: async () => ({ sdgBase64: "", nombreSdg: "", keyGuardada: false }),
    });
    expect(result.status).toBe(400);
    expect(result.body).toEqual({ ok: false, error: "faltan rfc, sucursal o contrasena" });
  });

  it("sin e-firma local → 404", async () => {
    const result = await csdSolicitudRoute({
      readBody: async () =>
        JSON.stringify({ rfc: "ABC831011XYZ", sucursal: "Matriz", contrasena: "abcdefgh" }),
      generar: async () => {
        throw new SinEfirmaError("ABC831011XYZ");
      },
    });
    expect(result.status).toBe(404);
    expect((result.body as { error: string }).error).toContain("No hay e-firma local");
  });

  it("campo inválido (contraseña corta) → 400", async () => {
    const result = await csdSolicitudRoute({
      readBody: async () =>
        JSON.stringify({ rfc: "ABC831011XYZ", sucursal: "Matriz", contrasena: "corta" }),
      generar: async () => {
        throw new ErrorCampo("contrasena", "contraseña inválida");
      },
    });
    expect(result.status).toBe(400);
    expect((result.body as { error: string }).error).toContain("contraseña");
  });

  it("error desconocido → 500 opaco", async () => {
    const result = await csdSolicitudRoute({
      readBody: async () =>
        JSON.stringify({ rfc: "ABC831011XYZ", sucursal: "Matriz", contrasena: "abcdefgh" }),
      generar: async () => {
        throw new Error("detalle interno sensible");
      },
    });
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ ok: false, error: "no se pudo generar la solicitud de CSD" });
  });
});
