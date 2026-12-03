import {
  cifradoConClave,
  decryptSecret,
  encryptSecret,
  generateKey,
} from "../../src/sat/cifrado.js";

describe("encryptSecret / decryptSecret (AES-256-GCM)", () => {
  it("round-trips un texto", () => {
    const key = generateKey();
    const c = cifradoConClave(key);
    const payload = "||4.0|...|cadena original|...||";
    expect(c.decrypt(c.encrypt(payload))).toBe(payload);
  });

  it("cifra distinto cada vez (IV aleatorio)", () => {
    const key = generateKey();
    const c = cifradoConClave(key);
    const a = c.encrypt("mismo texto");
    const b = c.encrypt("mismo texto");
    expect(a).not.toBe(b);
    expect(c.decrypt(a)).toBe("mismo texto");
    expect(c.decrypt(b)).toBe("mismo texto");
  });

  it("falla al descifrar con una clave distinta (tag no valida)", () => {
    const c = cifradoConClave(generateKey());
    const payload = c.encrypt("secreto");
    const otraClave = cifradoConClave(generateKey());
    expect(() => otraClave.decrypt(payload)).toThrow();
  });

  it("falla con un payload corrupto o corto", () => {
    const c = cifradoConClave(generateKey());
    expect(() => decryptSecret("corto", generateKey())).toThrow(/inválido/);
    expect(() => c.decrypt("not-base64!!")).toThrow();
  });

  it("no deja el texto plano visible en el payload", () => {
    const c = cifradoConClave(generateKey());
    const payload = c.encrypt("texto-en-claro");
    expect(payload).not.toContain("texto-en-claro");
  });
});
