/**
 * Factory de PACs desde env (FEP #220, T6 wiring).
 *
 * Cada PAC se habilita solo si tiene su `API_KEY` (y `BASE_URL` cuando aplica)
 * configurada. El router ordena por `(salud, costo)`; los PAC no configurados
 * simplemente no se instancian. Sin ningún PAC, `facturar` falla con un error
 * claro ("el router requiere al menos un PAC").
 *
 * Env vars (todas `FINTECIA_PAC_*`):
 *  - `FINTECIA_PAC_FD_API_KEY` / `FINTECIA_PAC_FD_BASE_URL` (Factura Digital)
 *  - `FINTECIA_PAC_CEFIDIA_API_KEY` / `_BASE_URL` / `_STAMP_PATH` (opc) / `_AUTH_HEADER` (opc)
 *  - `FINTECIA_PAC_TIMBRA_API_KEY` / `_BASE_URL` / `_STAMP_PATH` (opc) / `_AUTH_HEADER` (opc) / `_COST` (opc)
 */

import { FacturaDigitalAdapter } from "./adapters/factura-digital.js";
import { CefidiaAdapter } from "./adapters/cefidia.js";
import { TimbraAdapter } from "./adapters/timbra.js";
import type { PacTimbrePort } from "./types.js";

function trimBaseUrl(url: string | undefined): string | undefined {
  return url?.trim().replace(/\/+$/, "");
}

export function buildPacsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): PacTimbrePort[] {
  const pacs: PacTimbrePort[] = [];

  const fdApiKey = env.FINTECIA_PAC_FD_API_KEY?.trim();
  if (fdApiKey) {
    pacs.push(
      new FacturaDigitalAdapter({
        baseUrl:
          trimBaseUrl(env.FINTECIA_PAC_FD_BASE_URL) ??
          "https://facturadigital.com.mx",
        apiKey: fdApiKey,
      }),
    );
  }

  const cefidiaApiKey = env.FINTECIA_PAC_CEFIDIA_API_KEY?.trim();
  const cefidiaBase = trimBaseUrl(env.FINTECIA_PAC_CEFIDIA_BASE_URL);
  if (cefidiaApiKey && cefidiaBase) {
    pacs.push(
      new CefidiaAdapter({
        baseUrl: cefidiaBase,
        apiKey: cefidiaApiKey,
        stampPath: env.FINTECIA_PAC_CEFIDIA_STAMP_PATH?.trim() || "/invoice/stampxml",
        authHeader: env.FINTECIA_PAC_CEFIDIA_AUTH_HEADER?.trim(),
      }),
    );
  }

  const timbraApiKey = env.FINTECIA_PAC_TIMBRA_API_KEY?.trim();
  const timbraBase = trimBaseUrl(env.FINTECIA_PAC_TIMBRA_BASE_URL);
  if (timbraApiKey && timbraBase) {
    pacs.push(
      new TimbraAdapter({
        baseUrl: timbraBase,
        apiKey: timbraApiKey,
        stampPath: env.FINTECIA_PAC_TIMBRA_STAMP_PATH?.trim() || "/invoice/stampxml",
        authHeader: env.FINTECIA_PAC_TIMBRA_AUTH_HEADER?.trim(),
        costPerTimbre: env.FINTECIA_PAC_TIMBRA_COST
          ? Number(env.FINTECIA_PAC_TIMBRA_COST)
          : undefined,
      }),
    );
  }

  return pacs;
}
