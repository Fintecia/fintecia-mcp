import { readFileSync } from "node:fs";
import path from "node:path";
import * as crypto from "node:crypto";
import { signNonce } from "../../src/sat/efirma-sign.js";

/**
 * FEP #204, T7/S6 — firma del nonce del challenge de e-firma (MCP).
 *
 * `signNonce` firma el nonce con la e-firma local (nodecfdi `Credential`,
 * RSA-SHA256) y devuelve la firma en base64. Este test verifica que la firma
 * que produce el MCP sea EXACTAMENTE verificable por el contrato del backend
 * (`crypto.verify("RSA-SHA256", Buffer.from(nonce, "utf8"), publicKey, firma)`).
 *
 * Fixture: el mismo `fiel.cer`/`fiel.key` (PKCS#8 PEM cifrado, password `test-password`) que usa
 * `seal.test.ts`, para no introducir material nuevo.
 */
const CER = readFileSync(path.resolve(process.cwd(), "test/fixtures/fiel.cer"), "utf8");
const KEY = readFileSync(path.resolve(process.cwd(), "test/fixtures/fiel.key"), "utf8");

describe('signNonce — interop MCP ↔ backend (RSA-SHA256)', () => {
  it('produce una firma que crypto.verify valida contra el .cer', () => {
    const nonce = 'abc123def456_-';
    const firmaBase64 = signNonce(nonce, { cer: CER, key: KEY, password: 'test-password' });

    const cert = new crypto.X509Certificate(CER);
    const ok = crypto.verify(
      'RSA-SHA256',
      Buffer.from(nonce, 'utf8'),
      cert.publicKey,
      Buffer.from(firmaBase64, 'base64'),
    );
    expect(ok).toBe(true);
  });

  it('una firma de un nonce distinto NO valida', () => {
    const firma = signNonce('abc123def456_-', { cer: CER, key: KEY, password: 'test-password' });
    const cert = new crypto.X509Certificate(CER);
    const ok = crypto.verify(
      'RSA-SHA256',
      Buffer.from('otro-nonce-distinto', 'utf8'),
      cert.publicKey,
      Buffer.from(firma, 'base64'),
    );
    expect(ok).toBe(false);
  });
});
