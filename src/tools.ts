import { z } from "zod";

/**
 * Tool definitions for the Fintecia MCP server (read-only + local e-firma).
 *
 * Design contract (odd/tasks/mcp-local.md, work_items/179):
 * - "El agente razona, Fintecia calcula": tools `fintecia_*` return materialized
 *   results; the agent must NEVER re-sum raw data. Raw (`fintecia_transactions`)
 *   is for inspection only.
 * - Everything is read-only EXCEPT `cfdi_download` (triggers DescargaMasiva +
 *   upload), which carries `destructiveHint`.
 * - The local e-firma never leaves the machine; Fintecia only receives CFDI.
 */

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: z.ZodObject<Record<string, z.ZodTypeAny>>;
  annotations: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

export const TOOLS: ToolDef[] = [
  // ── Públicos SAT (cache local, sin cuenta) ──────────────────────────────
  {
    name: "sat_efos_check",
    description:
      "Check whether an RFC is on the SAT 69-B list (EFOS: contribuyentes con " +
      "operaciones presuntamente inexistentes). Returns situación (presunto / " +
      "definitivo / desvirtuado / sentencia favorable), oficio, and publication " +
      "dates. Public, no auth. Correctness-critical: a false 'clean' is dangerous.",
    inputSchema: z.object({
      rfc: z.string().describe("RFC del contribuyente a verificar (12 o 13 caracteres)."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "sat_debts_check",
    description:
      "Check whether an RFC appears on the SAT art. 69 list (contribuyentes con " +
      "créditos fiscales firmes y no pagados). Public, no auth.",
    inputSchema: z.object({
      rfc: z.string().describe("RFC del contribuyente a verificar."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "cfdi_verify",
    description:
      "Verify a CFDI's status against the SAT (ConsultaCFDIService): vigente / " +
      "cancelado / no encontrado, plus whether the emitter is on the 69-B/EFOS " +
      "list (ValidacionEFOS). Needs the exact QR fields (emisor RFC, receptor RFC, " +
      "total, UUID) or the raw XML. Public, no auth, no FIEL. Note: 'vigente' only " +
      "means 'not canceled' — it does NOT imply deductible or that the operation existed.",
    inputSchema: z.object({
      uuid: z.string().optional().describe("Folio fiscal (UUID) del CFDI."),
      emisorRfc: z.string().optional().describe("RFC del emisor."),
      receptorRfc: z.string().optional().describe("RFC del receptor."),
      total: z.number().optional().describe("Total del CFDI (con decimales exactos)."),
      xmlBase64: z.string().optional().describe("XML timbrado completo en base64 (alternativa a los 4 campos)."),
    }),
    annotations: { readOnlyHint: true },
  },

  // ── Descarga (e-firma local) ────────────────────────────────────────────
  {
    name: "fintecia_efirmas",
    description:
      "List the e-firmas registered locally on this machine (RFC + whether its " +
      "password is in the OS keyring). Call before cfdi_download to learn which " +
      "RFC to use: if exactly one is returned, use it directly; if several, ask " +
      "the user. Local read — no Fintecia account needed.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_facturas_recurrentes",
    description:
      "List recurring-invoice drafts detected from your issued CFDI history " +
      "(same receptor + regular interval + similar amount), and confirm or " +
      "ignore them. Actions: 'list' (default — returns the pre-filled drafts), " +
      "'confirm' (save a receptor as a recurring invoice), 'ignore' (dismiss a " +
      "receptor). The confirmed state is stored locally (never uploaded). " +
      "Requires taxpayerRfc (from fintecia_profile / fintecia_efirmas).",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del taxpayer (emisor)."),
      action: z
        .enum(["list", "confirm", "ignore"])
        .optional()
        .describe("list | confirm | ignore. Default: list."),
      receptorRfc: z
        .string()
        .optional()
        .describe("RFC del receptor (para confirm/ignore)."),
      intervalDays: z.number().optional().describe("Días entre facturas (confirm)."),
      averageAmount: z.number().optional().describe("Monto promedio (confirm)."),
      lastDate: z.string().optional().describe("Última fecha YYYY-MM-DD (confirm)."),
      prefill: z
        .unknown()
        .optional()
        .describe(
          "Pre-fill completo del borrador (receptor + conceptos + forma/método) tal cual lo devuelve 'list'; pasalo verbatim en 'confirm' para no perderlo.",
        ),
      autoEmit: z
        .boolean()
        .optional()
        .describe("Auto-emitir esta factura recurrente cuando venza (default false)."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "cfdi_download",
    description:
      "Download CFDIs from the SAT for a period using the LOCAL e-firma (never " +
      "uploaded to Fintecia). Use the rfc from fintecia_efirmas. Emitidos = " +
      "invoices you issued; recibidos = invoices you received. Runs in the " +
      "background and takes a few minutes (the SAT prepares packages async): " +
      "returns a jobId immediately, then poll cfdi_download_status until it " +
      "completes and tell the user when their CFDIs are ready. Only the " +
      "resulting CFDIs are uploaded to Fintecia (the .cer/.key/password never " +
      "leave the machine).",
    inputSchema: z.object({
      tipo: z.enum(["emitidos", "recibidos", "ambos"]).describe("Qué descargar."),
      desde: z.string().describe("Fecha de inicio (YYYY-MM-DD)."),
      hasta: z.string().describe("Fecha de fin (YYYY-MM-DD)."),
      rfc: z
        .string()
        .describe("RFC de la e-firma local a usar (clave del FielProvider)."),
    }),
    annotations: { destructiveHint: true },
  },
  {
    name: "cfdi_download_status",
    description:
      "Poll a DescargaMasiva job (autentica → verificacion → descarga → upload). " +
      "Re-check every ~30 seconds while it is 'running'. When status is " +
      "'completed', tell the user their CFDIs were downloaded and processed, " +
      "then read them with the fintecia_* tools. If 'failed', surface the error " +
      "to the user.",
    inputSchema: z.object({
      jobId: z.string().describe("ID del job devuelto por cfdi_download."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "cfdi_sync_status",
    description: "How up-to-date the local CFDI data is (last successful download, pending catch-up).",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true },
  },

  // ── Read local (S4) — metadata + XML crudo desde zips locales ───────────
  {
    name: "cfdi_local_search",
    description:
      "List/search CFDI by metadata (emisorNombre, receptorNombre, serie, folio, " +
      "uuid) reading the LOCAL downloaded zips (~/.fintecia/mcp/downloads), NOT " +
      "the backend. Call with no query to list everything; pass a query to filter. " +
      "Returns metadata entries (uuid, emisor/receptor nombre + RFC, serie, folio, " +
      "fecha, total). Local read — no Fintecia account/backend needed.",
    inputSchema: z.object({
      query: z.string().optional().describe("Texto a buscar (nombre emisor/receptor, serie, folio o UUID)."),
      limit: z.number().int().min(1).max(100).optional().describe("Máx resultados (default 100)."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "cfdi_local_detail",
    description:
      "Return the raw CFDI XML for a UUID from the local downloaded zips. Use " +
      "after cfdi_local_search to inspect the full invoice (the backend drops the " +
      "raw XML after processing, so the local zip is the only surviving copy). " +
      "Local read — no Fintecia account/backend needed.",
    inputSchema: z.object({
      uuid: z.string().describe("Folio fiscal (UUID) del CFDI a leer."),
    }),
    annotations: { readOnlyHint: true },
  },

  // ── Fintecia (auth, materializado) ──────────────────────────────────────
  {
    name: "fintecia_profile",
    description:
      "Who the authenticated user is and which taxpayer(s) they are linked to " +
      "(multi-taxpayer). Call this first among the fintecia_* reads to learn the " +
      "available taxpayer RFCs.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_transactions",
    description:
      "Income/expenses across CFDI + bank, filterable by text. " +
      "Raw data: use for INSPECTION only, never to sum totals — use " +
      "fintecia_financials for any 'how much' answer.",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente."),
      query: z.string().optional().describe("Texto a buscar (descripción, referencia, UUID)."),
      limit: z.number().int().min(1).max(100).optional(),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_financials",
    description:
      "Materialized financial statements computed by Fintecia — use ALWAYS to answer " +
      "'how much', never recompute from raw transactions. Every money field is an object " +
      "{ currency: 'MXN', amount: number } (sign is meaningful: a negative liability/supplier " +
      "is an anticipo, they owe you). Returns: balances (assets/liabilities), periodNet " +
      "(income, expenses, taxes = ISR causado + PTU, isrRetenido = prepaid ISR a favor [PF only], " +
      "result = income − expenses − taxes), receivablesPayables, cash, iva (balance-sheet IVA), " +
      "ratios, health, and the full NIF B-3 incomeStatement and NIF B-6 balanceSheet. " +
      "For the meaning of each field, call fintecia_glosario first.",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente a consultar."),
      periodKey: z.string().optional().describe(
        "Período: YYYY (año), YYYY-QN (trimestre) o YYYY-MM (mes). Default: mes actual.",
      ),
      hasta: z.string().optional().describe(
        "Corte (YYYY-MM-DD), default hoy. Deprecado en favor de periodKey.",
      ),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_reconciliation",
    description:
      "Bank↔CFDI reconciliation status: matched, suggested, pending approval, " +
      "unmatched. READ-ONLY — bank statement PDF upload is not yet available in " +
      "this version (reconciliation only reports on data already imported).",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente a consultar."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_tax_summary",
    description: "Materialized ISR/IVA summary per period (computed by Fintecia).",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente."),
      periodo: z.string().describe("Periodo, ej. '2026-11'."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_risk_report",
    description:
      "Cross ALL counterparties against the SAT 69-B/69 lists, with severity and " +
      "amounts billed to each. Materialized by Fintecia.",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_risk_check",
    description:
      "Risk card for a single supplier RFC: 69-B status, art. 69, canceled invoices, " +
      "and payment anomalies in your history.",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente."),
      rfc: z.string().describe("RFC del proveedor a evaluar."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_deductibility",
    description:
      "Per-expense deductibility verdict: CFDI valid + paid via bank (not cash) + " +
      "supplier not on 69-B. Materialized by Fintecia. Returns deducible / no " +
      "deducible / en riesgo / pendiente with evidence.",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_pedir_factura",
    description:
      "Pre-written message to ask a supplier for your invoice (CFDI), so the " +
      "receptor only shares the minimum the SAT requires (RFC + razón social + " +
      "C.P. + uso CFDI). Escenarios: 'solicitud' (normal request), " +
      "'correccion_global' (the seller already invoiced the sale to público en " +
      "general — includes the SAT correction procedure with legal basis), and " +
      "'recurso_negativa' (the seller refuses — conciliación / denuncia / Profeco). " +
      "Fintecia suggests, never affirms. Requires taxpayerRfc (from " +
      "fintecia_profile / fintecia_efirmas); usoCfdi is required for solicitud and " +
      "correccion_global.",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente (receptor que pide la factura)."),
      escenario: z
        .enum(["solicitud", "correccion_global", "recurso_negativa"])
        .describe("solicitud | correccion_global | recurso_negativa."),
      usoCfdi: z
        .string()
        .optional()
        .describe("Uso de CFDI del gasto (catálogo c_UsoCFDI, ej. G03/D01). Requerido en solicitud y correccion_global."),
      proveedorRfc: z.string().optional().describe("RFC del proveedor (opcional, contexto del gasto)."),
      proveedorNombre: z.string().optional().describe("Nombre / razón social del proveedor (opcional)."),
      monto: z.number().positive().optional().describe("Monto del gasto (opcional, contexto)."),
      fecha: z.string().optional().describe("Fecha del gasto YYYY-MM-DD (opcional, contexto)."),
    }),
    annotations: { readOnlyHint: true },
  },

  // ── Emisión (BYO-CSD, local) ────────────────────────────────────────────
  {
    name: "cfdi_emitir",
    description:
      "Emit a CFDI 4.0 (ingreso) 'en un clic': sign with the LOCAL CSD, stamp via " +
      "a PAC (health/cost router), save the stamped XML locally, and upload the " +
      "accounting extract to Fintecia (cfdiToEntry). The .key never leaves the " +
      "machine. Collect ALL invoice data from the user first (receptor, conceptos, " +
      "forma/método de pago, uso CFDI…). If pre-stamp validation fails, it does " +
      "NOT stamp (no folio spent).",
    inputSchema: z.object({
      emisorRfc: z
        .string()
        .describe("RFC de la e-firma/CSD local a usar para firmar (clave del FielProvider)."),
      emisorRegimenFiscal: z
        .string()
        .describe("Régimen fiscal del emisor (catálogo c_RegimenFiscal)."),
      receptor: z.object({
        rfc: z.string().describe("RFC del receptor."),
        nombre: z.string().describe("Nombre/razón social del receptor."),
        codigoPostal: z.string().describe("Código postal del receptor."),
        regimenFiscalReceptor: z
          .string()
          .describe("Régimen fiscal del receptor (c_RegimenFiscal)."),
        usoCfdi: z.string().describe("Uso del CFDI (catálogo c_UsoCFDI)."),
      }),
      conceptos: z
        .array(
          z.object({
            claveProdServ: z.string().describe("Clave del catálogo c_ClaveProdServ."),
            cantidad: z.number().describe("Cantidad."),
            claveUnidad: z.string().describe("Clave de unidad (c_ClaveUnidad)."),
            descripcion: z.string().describe("Descripción del concepto."),
            valorUnitario: z.number().describe("Valor unitario (MXN)."),
            objetoImp: z.string().describe("Objeto del impuesto (c_ObjetoImp: 01/02/03)."),
            traslados: z
              .array(
                z.object({
                  impuesto: z.string().describe('"002" IVA, "001" ISR.'),
                  tipoFactor: z.enum(["Tasa", "Cuota", "Exento"]),
                  tasaOCuota: z
                    .number()
                    .nullable()
                    .describe("Fracción (0.16 = 16%). Null para Exento."),
                  base: z.number().describe("Base gravable."),
                  importe: z.number().describe("Importe del impuesto."),
                }),
              )
              .optional(),
          }),
        )
        .describe("Conceptos de la factura."),
      formaPago: z.string().describe("Forma de pago (catálogo c_FormaPago)."),
      metodoPago: z.enum(["PUE", "PPD"]).describe("Método de pago."),
      moneda: z.string().describe("Moneda (ej. MXN)."),
      exportacion: z.string().describe("Clave de exportación (c_Exportacion)."),
      lugarExpedicion: z
        .string()
        .describe("Código postal del lugar de expedición."),
      serie: z.string().optional().describe("Serie (opcional)."),
      folio: z.string().optional().describe("Folio (opcional)."),
      idempotencyKey: z
        .string()
        .optional()
        .describe(
          "Clave única de idempotencia: si reintentás con la misma clave, no se " +
            "re-timbra y se devuelve el resultado ya emitido.",
        ),
    }),
    annotations: { destructiveHint: true },
  },
  {
    name: "fintecia_registrar_pago",
    description:
      "Registrar un pago (emite el REC / complemento de pago) de una factura PPD " +
      "ya emitida: sign with the LOCAL CSD, stamp via a PAC, save the stamped XML " +
      "locally and return the REC UUID. Derives numParcialidad / impSaldoAnt / " +
      "impSaldoInsoluto from the invoice total and prior payments — never from the " +
      "caller. The facturaPpdUuid must already exist in the local issued-invoices " +
      "store (use fintecia_local_search or the webapp list of PPD invoices first). " +
      "Rejects overpayment (monto > remaining balance).",
    inputSchema: z.object({
      emisorRfc: z
        .string()
        .describe("RFC de la e-firma/CSD local a usar para firmar el REC (clave del FielProvider)."),
      facturaPpdUuid: z
        .string()
        .describe("UUID de la factura PPD que se está pagando (IdDocumento del REC)."),
      fechaPago: z
        .string()
        .describe("Fecha del pago (YYYY-MM-DD o YYYY-MM-DDTHH:mm:ss)."),
      formaDePagoP: z
        .string()
        .describe("Forma de pago del REC (catálogo c_FormaPago)."),
      monedaP: z.string().describe("Moneda del pago (ej. MXN)."),
      monto: z.number().positive().describe("Monto del pago (mayor a 0)."),
      numOperacion: z
        .string()
        .optional()
        .describe("Número de operación bancaria del pago (opcional)."),
      tipoCambioP: z
        .number()
        .optional()
        .describe("Tipo de cambio del pago (opcional)."),
    }),
    annotations: { destructiveHint: true },
  },

  // ── Catálogo de clientes (receptores) ──────────────────────────────────
  {
    name: "fintecia_clients",
    description:
      "List or search the client catalog (receptores de facturas emitidas). " +
      "Pass a query to search by RFC or razón social; no query lists all. " +
      "These clients feed the receptor of 'facturar en un clic'.",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente."),
      query: z.string().optional().describe("Texto a buscar (RFC o razón social)."),
    }),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_client_create",
    description:
      "Create a client (receptor) in the catalog. Requires the RFC, razón social, " +
      "C.P., régimen fiscal del receptor y uso CFDI; emails is optional (for the " +
      "post-stamp email).",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente."),
      rfc: z.string().describe("RFC del receptor."),
      razonSocial: z.string().describe("Razón social / nombre del receptor."),
      codigoPostal: z.string().describe("Código postal del receptor."),
      regimenFiscalReceptor: z.string().describe("Régimen fiscal del receptor (c_RegimenFiscal)."),
      usoCfdi: z.string().describe("Uso CFDI (c_UsoCFDI)."),
      emails: z.array(z.string()).optional().describe("Emails para enviar la factura."),
    }),
    annotations: { destructiveHint: true },
  },
  {
    name: "fintecia_client_update",
    description:
      "Update the mutable fields of a client (razonSocial, codigoPostal, " +
      "regimenFiscalReceptor, usoCfdi, emails).",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente."),
      clientId: z.string().describe("ID del cliente a actualizar."),
      razonSocial: z.string().optional(),
      codigoPostal: z.string().optional(),
      regimenFiscalReceptor: z.string().optional(),
      usoCfdi: z.string().optional(),
      emails: z.array(z.string()).optional(),
    }),
    annotations: { destructiveHint: true },
  },
  {
    name: "fintecia_client_delete",
    description: "Delete a client from the catalog.",
    inputSchema: z.object({
      taxpayerRfc: z.string().describe("RFC del contribuyente."),
      clientId: z.string().describe("ID del cliente a eliminar."),
    }),
    annotations: { destructiveHint: true },
  },
  {
    name: "fintecia_client_candidates",
    description:
      "Suggest clients derived from your locally-downloaded EMITIDOS (issued " +
      "invoices). Each distinct receptor becomes a candidate (RFC + razón social). " +
      "Use it to pre-populate the client catalog — the user confirms which to add " +
      "(never auto-creates). Local read, no backend.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true },
  },
  {
    name: "fintecia_auto_download",
    description:
      "Control the automatic SAT CFDI download: trigger a download now, read the " +
      "last-run status, enable/disable it per RFC, or set the global frequency in " +
      "hours. Without arguments it returns the current settings.",
    inputSchema: z.object({
      action: z.enum(["run-now", "status"]).optional().describe("run-now triggers a download; status reads the last-run state."),
      rfc: z.string().optional().describe("RFC to enable/disable (used together with enabled)."),
      enabled: z.boolean().optional().describe("Enable/disable the automatic download for rfc."),
      frequencyHours: z.number().int().positive().optional().describe("Global download frequency in hours."),
    }),
    annotations: { destructiveHint: true },
  },
  {
    name: "csd_generar_solicitud",
    description:
      "Generate the CSD request (.sdg) for a contributor from their LOCAL e-firma " +
      "(BYO-CSD, without Java/Certifica). Saves the CSD private key (.key) locally as " +
      "a pending CSD and writes the .sdg to Downloads — the user uploads that .sdg to " +
      "CertiSAT Web and, when the .cer arrives (~24h), loads it in the app. The .key " +
      "never leaves the machine.",
    inputSchema: z.object({
      rfc: z.string().describe("RFC de la e-firma local a usar."),
      sucursal: z.string().describe("Nombre de la sucursal o unidad (máx. 64)."),
      contrasena: z
        .string()
        .describe("Contraseña NUEVA para el CSD a generar (8-256, ASCII)."),
    }),
    annotations: { destructiveHint: true },
  },
];
