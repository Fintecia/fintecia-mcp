import { PublicLookupClient, normalizeRfc } from "./public/lookup.js";
import { getInstallId } from "./telemetry/installId.js";
import { getInstallRef } from "./telemetry/installRef.js";
import { linkIdentityPayload } from "./telemetry/identity.js";
import { buildExpresionImpresa, VerificationClient } from "./public/verify.js";
import {
  validateDownloadArgs,
  type DescargaTipo,
  type DownloadPhase,
  type DownloadArgs,
  type Period,
} from "./sat/parse.js";
import { UploadClient, type UploadRejection } from "./sat/upload.js";
import { extractoFromXml, unzipBase64Zip } from "./sat/ingest.js";
import { createAutoDownloadTrigger } from "./sat/autoDownloadTrigger.js";
import { readAutoDownloadSettings, type AutoDownloadSettings } from "./config.js";
import { autoDownloadAction } from "./sat/autoDownloadAction.js";
import { startAutoDownload, type AutoDownloadLoop } from "./sat/autoDownload.js";
import type { CifradoBinario } from "./sat/cifrado.js";
import {
  InMemoryFielProvider,
  type FielMaterial,
  type FielProvider,
} from "./sat/fielProvider.js";
import { extractRazonSocial } from "./fiel/fiel.js";
import {
  InMemoryJobStore,
  summarizeDownloadStatus,
  type DownloadJob,
  type DownloadStatus,
  type JobStore,
} from "./sat/jobs.js";
import {
  FileDownloadArtifactStore,
  buildRequestKey,
  type DownloadArtifactStore,
} from "./sat/artifacts.js";
import { ReadClient } from "./fin/read.js";
import {
  CfdiIndexStore,
  defaultDownloadsDir,
  defaultIndexFile,
} from "./fin/cfdiIndex.js";
import { readCfdiXml, searchEntries } from "./fin/readLocal.js";
import { derivarCandidatos } from "./fin/clientCandidates.js";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { solicitudCsd } from "./sat/csd-solicitud/solicitud.js";
import { derToPem } from "./sat/csd-solicitud/pem.js";
import type { FielStore } from "./fiel/store.js";
import {
  type FacturarInput,
} from "./sat/emision/facturar.js";
import { emitirFactura } from "./sat/emision/emitirFactura.js";
import {
  resolverRazonSocial,
  razonSocialFromProfile,
} from "./sat/emision/emisorProfile.js";
import { FileIdempotencyStore, type IdempotencyStore } from "./sat/emision/idempotency.js";
import { makeStampViaBackend } from "./sat/emision/stamp-client.js";
import { registrarPago } from "./sat/emision/pagar.js";
import {
  findFacturaPpd,
  makeLoadFacturaPpd,
  makePagosPrevios,
} from "./sat/emision/pagarPorts.js";
import {
  FileEmitidosStore,
  type EmitidosStore,
} from "./sat/emision/emitidos-store.js";
import { FileRecurringStore, type RecurringStore, type RecurringInvoicePrefill } from "./fin/recurringStore.js";
import { FileIgnoredCandidatesStore, type IgnoredCandidatesStore } from "./fin/ignoredCandidates.js";
import { RecurringClient, type RecurringInvoiceWire } from "./fin/recurringClient.js";
import { migrateRecurring, fileIsMigrated, fileMarkMigrated } from "./fin/recurringMigration.js";
import { frequencyFromIntervalDays } from "./fin/recurringCreate.js";
import { FileFolioStore, type FolioStore } from "./fin/folioStore.js";
import { runAutoEmit, type RecurringEmissionBackend } from "./fin/autoEmitRun.js";

/**
 * #195 — resuelve el `periodKey` de `fintecia_financials`. `periodKey`
 * (YYYY / YYYY-QN / YYYY-MM) tiene precedencia; si falta, `hasta` se trunca a
 * mes (compat). Devuelve `undefined` cuando no hay corte.
 */
export function resolveFinancialsPeriodKey(input: {
  periodKey?: unknown;
  hasta?: unknown;
}): string | undefined {
  const pk = typeof input.periodKey === "string" ? input.periodKey.trim() : "";
  if (pk) return pk;
  const hasta = typeof input.hasta === "string" ? input.hasta.trim() : "";
  return hasta ? hasta.slice(0, 7) : undefined;
}

/**
 * Tool handlers. Real implementations are wired here as they land (T1b+);
 * un-implemented tools keep a stub that names the pending task.
 *
 * The e-firma NEVER leaves the machine: `cfdi_download` resolves the FIEL
 * material locally through a `FielProvider` (`.cer` + `.key` + re-entered
 * password) and only uploads the resulting CFDIs to Fintecia.
 */

export type ToolResult = { content: Array<{ type: "text"; text: string }> };
export type ToolHandler = (input: Record<string, unknown>) => Promise<ToolResult>;

/** Emits a first-party telemetry event (event name + optional non-PII data). */
export type TelemetryEmitter = (event: string, data?: Record<string, unknown>) => void;

/** Minimal SAT DescargaMasiva port — injectable for tests (nodecfdi seam). */
export interface DescargaClientPort {
  descargar(material: FielMaterial, periodo: Period, tipo: DescargaTipo): Promise<string[]>;
}

export interface HandlerDeps {
  /** Local FIEL resolver. T1b wires the keychain; T2 ships the in-memory stub. */
  fielProvider?: FielProvider;
  /** Store local de Identidad Fiscal (para guardar la .key del CSD pendiente). */
  fielStore?: FielStore;
  /** Download job registry (in-memory in T2). */
  jobStore?: JobStore;
  /** Disk persistence for downloaded packages (retry without re-downloading). */
  artifactStore?: DownloadArtifactStore;
  /** Lists locally-registered e-firmas (RFC + keyring password status). */
  listEfirmas?: () => Promise<Array<{ rfc: string; hasPassword: boolean }>>;
  /** Fintecia backend base URL for the upload endpoint (FINTECIA_API_URL). */
  uploadBaseUrl?: string;
  /** Resolves the current Firebase ID token (T3 wires the device-flow session). */
  getAuthToken?: () => Promise<string | null>;
  /** Injectable fetch for the upload client (tests). */
  fetchFn?: typeof fetch;
  /** Emits activation telemetry events (download_*, upload_completed, ...). */
  emit?: TelemetryEmitter;
  /** Injectable SAT download client (tests); defaults to the nodecfdi client. */
  descargaClient?: DescargaClientPort;
  /** Local CFDI zip dir for read-local (T4). Defaults to ~/.fintecia/mcp/downloads. */
  cfdiLocalDir?: string;
  /** Local CFDI metadata index file (T4). Defaults to ~/.fintecia/mcp/cfdi-index.json. */
  cfdiIndexFile?: string;
  /** Cifrado en reposo de los zips (issue #230). Opcional; sin él, texto plano. */
  cifradoBinario?: CifradoBinario;
  /** Store local de emitidos (FEP #220 T7). Default: `FileEmitidosStore`. */
  emitidosStore?: EmitidosStore;
  /** Store local de facturas recurrentes (FEP #246). Default: `FileRecurringStore`. */
  recurringStore?: RecurringStore;
  /** Store de foliado consecutivo (Serie+Folio, control interno). Default: `FileFolioStore`. */
  folioStore?: FolioStore;
  /** RFCs ignorados (candidatos a cliente descartados). Default: `FileIgnoredCandidatesStore`. */
  ignoredCandidates?: IgnoredCandidatesStore;
  /** Store de idempotencia del emitir. Default: `FileIdempotencyStore`. */
  idempotencyStore?: IdempotencyStore;
  /** Controlador de la auto-descarga (seteado por createRuntime tras crearlo). */
  autoDownload?: AutoDownloadController;
}

function stub(name: string): ToolHandler {
  return async () => ({
    content: [
      {
        type: "text",
        text: `[fintecia-mcp] "${name}" is defined but not yet implemented (T1–T8).`,
      },
    ],
  });
}

function text(value: string): ToolResult {
  return { content: [{ type: "text", text: value }] };
}

function json(value: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

/**
 * Mapea el input crudo del tool `cfdi_emitir` (ya validado por el zod del
 * `inputSchema`) al `FacturarInput` tipado. Los `traslados` son opcionales y
 * las fracciones pueden ser null (Exento).
 */
function toFacturarInput(input: Record<string, unknown>): FacturarInput {
  const receptor = input.receptor as Record<string, unknown>;
  const conceptos = (input.conceptos as Array<Record<string, unknown>>).map(
    (c) => {
      const traslados = c.traslados as Array<Record<string, unknown>> | undefined;
      return {
        claveProdServ: String(c.claveProdServ),
        cantidad: Number(c.cantidad),
        claveUnidad: String(c.claveUnidad),
        descripcion: String(c.descripcion),
        valorUnitario: Number(c.valorUnitario),
        objetoImp: String(c.objetoImp),
        traslados: traslados?.map((t) => ({
          impuesto: String(t.impuesto),
          tipoFactor: t.tipoFactor as "Tasa" | "Cuota" | "Exento",
          tasaOCuota: t.tasaOCuota == null ? null : Number(t.tasaOCuota),
          base: Number(t.base),
          importe: Number(t.importe),
        })),
      };
    },
  );

  return {
    emisorRfc: String(input.emisorRfc),
    emisorRegimenFiscal: String(input.emisorRegimenFiscal),
    receptor: {
      rfc: String(receptor.rfc),
      nombre: String(receptor.nombre),
      codigoPostal: String(receptor.codigoPostal),
      regimenFiscalReceptor: String(receptor.regimenFiscalReceptor),
      usoCfdi: String(receptor.usoCfdi),
    },
    conceptos,
    formaPago: String(input.formaPago),
    metodoPago: input.metodoPago as "PUE" | "PPD",
    moneda: String(input.moneda),
    exportacion: String(input.exportacion),
    lugarExpedicion: String(input.lugarExpedicion),
    ...(input.serie != null ? { serie: String(input.serie) } : {}),
    ...(input.folio != null ? { folio: String(input.folio) } : {}),
  };
}

/**
 * FEP #268 T4 — motor ÚNICO de auto-emisión (S11): emite el lote `due` con
 * `emitirFactura()` (post-timbrado completo S5) y hace el claim atómico
 * `due → emitted` (S8). Reemplaza el motor viejo (FEP #251) que emitía sin el
 * post-timbrado completo desde el download loop. Se invoca desde el tool
 * `fintecia_facturas_recurrentes` action `emit-due`.
 *
 * Aprobación explícita (S8):
 *   - batch (`onlyId` undefined): emite las `due` "pendientes de aprobación";
 *     las "vencidas" NO entran (se deciden una a una).
 *   - individual (`onlyId`): emite SOLO esa recurrente — para "vencida" es el
 *     "emitir tarde" explícito (CFDI con Fecha = expedición real, S13).
 */
export async function emitDueInvoices(
  deps: HandlerDeps,
  taxpayerRfc: string,
  onlyId?: string,
): Promise<unknown> {
  const fielProvider = deps.fielProvider ?? new InMemoryFielProvider();
  const emitidosStore =
    deps.emitidosStore ?? new FileEmitidosStore(undefined, deps.cifradoBinario);
  const folioStore = deps.folioStore ?? new FileFolioStore();
  const recurringClient = new RecurringClient({
    baseUrl: deps.uploadBaseUrl ?? "",
    getAuthToken: deps.getAuthToken ?? (async () => null),
    fetchFn: deps.fetchFn,
  });
  const readClient = new ReadClient({
    baseUrl: deps.uploadBaseUrl ?? "",
    getAuthToken: deps.getAuthToken ?? (async () => null),
    fetchFn: deps.fetchFn,
  });

  let profile: unknown | null = null;
  const getRegimenFiscal = async (emisorRfc: string): Promise<string | null> => {
    if (profile === null) {
      try {
        profile = await readClient.readRaw("/api/v1/mcp/profile");
      } catch {
        return null;
      }
    }
    const taxpayers = (profile as {
      taxpayers?: Array<{
        rfc?: string | null;
        regimenFiscal?: string | null;
        regimenesFiscales?: string[] | null;
      }>;
    }).taxpayers ?? [];
    const tp = taxpayers.find(
      (t) => (t.rfc ?? "").toUpperCase() === emisorRfc.toUpperCase(),
    );
    if (!tp) return null;
    return tp.regimenFiscal ?? tp.regimenesFiscales?.[0] ?? null;
  };

  const getEmisorNombre = async (emisorRfc: string): Promise<string | null> => {
    if (profile === null) {
      try {
        profile = await readClient.readRaw("/api/v1/mcp/profile");
      } catch {
        return null;
      }
    }
    return razonSocialFromProfile(profile, emisorRfc);
  };

  // `facturar` (dentro de emitirFactura) llama `loadFiel(rfc)` ANTES que
  // `stamp(xml)`; capturar el RFC del emisor acá deja que `stamp` firme el
  // taxpayer correcto por record.
  let currentEmisorRfc = "";
  const emitirDeps = {
    facturarDeps: {
      loadFiel: (rfc: string, tipo?: Parameters<FielProvider["load"]>[1]) => {
        currentEmisorRfc = rfc;
        return fielProvider.load(rfc, tipo);
      },
      stamp: (xmlSellado: string) =>
        makeStampViaBackend({
          baseUrl: deps.uploadBaseUrl ?? "",
          taxpayerRfc: currentEmisorRfc,
          getAuthToken: deps.getAuthToken ?? (async () => null),
          fetchFn: deps.fetchFn,
        })(xmlSellado),
      emitidosStore,
    },
    folioStore,
    idempotencyStore: deps.idempotencyStore ?? new FileIdempotencyStore(),
    recurringStore: deps.recurringStore ?? new FileRecurringStore(),
    emit: deps.emit,
    origin: "auto" as const,
    backend: {
      baseUrl: deps.uploadBaseUrl,
      getAuthToken: deps.getAuthToken,
      fetchFn: deps.fetchFn,
    },
  };

  const backend: RecurringEmissionBackend = {
    listDue: async (rfc) => {
      const body = (await recurringClient.list(rfc)) as { recurring?: RecurringInvoiceWire[] };
      return (body.recurring ?? []).filter((r) => r.estado === "due");
    },
    claim: (rfc, id) => recurringClient.claim(rfc, id),
  };

  return runAutoEmit({
    taxpayerRfc,
    backend,
    emitirFactura,
    emitirDeps,
    getRegimenFiscal,
    getEmisorNombre,
    notify: deps.emit,
    ...(onlyId ? { onlyId } : {}),
  });
}

export function createHandlers(deps: HandlerDeps = {}): Map<string, ToolHandler> {
  const fielProvider = deps.fielProvider ?? new InMemoryFielProvider();
  const jobStore = deps.jobStore ?? new InMemoryJobStore();

  const publicClient = new PublicLookupClient({
    baseUrl: deps.uploadBaseUrl ?? "",
    getAuthToken: deps.getAuthToken ?? (async () => null),
    fetchFn: deps.fetchFn,
  });

  const readClient = new ReadClient({
    baseUrl: deps.uploadBaseUrl ?? "",
    getAuthToken: deps.getAuthToken ?? (async () => null),
    fetchFn: deps.fetchFn,
  });

  const recurringStore = deps.recurringStore ?? new FileRecurringStore();
  const recurringClient = new RecurringClient({
    baseUrl: deps.uploadBaseUrl ?? "",
    getAuthToken: deps.getAuthToken ?? (async () => null),
    fetchFn: deps.fetchFn,
  });
  const folioStore = deps.folioStore ?? new FileFolioStore();
  const ignoredCandidates = deps.ignoredCandidates ?? new FileIgnoredCandidatesStore();

  const handlers = new Map<string, ToolHandler>();

  handlers.set("sat_efos_check", async (input) => {
    const rfc = normalizeRfc(String(input.rfc ?? ""));
    const { found, entry } = await publicClient.checkEfos(rfc);
    if (!found || !entry) {
      return text(
        `RFC ${rfc}: no aparece en el listado 69-B (operaciones presuntamente inexistentes).`,
      );
    }
    const oficio = entry.oficio ? ` · oficio ${entry.oficio}` : "";
    return text(
      `RFC ${entry.rfc}: ${entry.situacion.toUpperCase()}${oficio} — ${entry.nombre}.`,
    );
  });

  handlers.set("sat_debts_check", async (input) => {
    const rfc = normalizeRfc(String(input.rfc ?? ""));
    const { found, entry } = await publicClient.checkDebts(rfc);
    if (!found || !entry) {
      return text(
        `RFC ${rfc}: no aparece en el listado art. 69 (créditos fiscales firmes).`,
      );
    }
    return text(
      `RFC ${entry.rfc}: crédito fiscal firme (art. 69) — ${entry.nombre}.`,
    );
  });

  handlers.set("cfdi_verify", async (input) => {
    const uuid = String(input.uuid ?? "");
    const emisorRfc = String(input.emisorRfc ?? "");
    const receptorRfc = String(input.receptorRfc ?? "");
    const total = Number(input.total);

    if (!uuid || !emisorRfc || !receptorRfc || !Number.isFinite(total)) {
      return text(
        "cfdi_verify: se requieren uuid, emisorRfc, receptorRfc y total (o xmlBase64).",
      );
    }

    const expresion = buildExpresionImpresa({ emisorRfc, receptorRfc, total, uuid });
    const client = new VerificationClient(deps.fetchFn ?? fetch);
    const result = await client.consulta(expresion);

    const efos = result.validacionEfos
      ? ` · ValidacionEFOS ${result.validacionEfos}`
      : "";
    return text(
      `CFDI ${uuid}: ${result.estado}${efos}${result.codigoEstatus ? ` · ${result.codigoEstatus}` : ""}.`,
    );
  });

  handlers.set("cfdi_download", async (input) => {
    const args = validateDownloadArgs(input);
    // Gate BEFORE the (real, destructive) SAT download: without a loopback
    // session the upload would fail anyway, and we must not burn a SAT
    // DescargaMasiva request (and FIEL signing) on a request that can never
    // complete.
    const idToken = await (deps.getAuthToken?.() ?? Promise.resolve(null));
    if (!idToken) {
      throw new Error(
        "Inicia sesión primero (fintecia_login) antes de descargar CFDIs.",
      );
    }
    const material = await fielProvider.load(args.rfc);
    if (!material) {
      throw new Error(
        `No hay e-firma local registrada para el RFC ${args.rfc}. ` +
          `Conecta la e-firma primero (vinculación T1b).`,
      );
    }
    const job = jobStore.create({
      tipo: args.tipo,
      desde: args.desde,
      hasta: args.hasta,
      rfc: args.rfc,
    });
    // Activation telemetry: the SAT download is about to start (gates passed).
    // jobId is a session-local UUID — no RFC / raw args leak into telemetry.
    deps.emit?.("download_started", { jobId: job.jobId });
    // Async by contract: fire the download+upload in the background, surface
    // the job id immediately. Failures land on the job (not lost): the agent
    // reads them via cfdi_download_status.
    void runDownloadJob(job, material, args, { deps, jobStore }).catch((err) => {
      jobStore.update(job.jobId, {
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
        finishedAt: new Date().toISOString(),
      });
    });
    return json({
      jobId: job.jobId,
      status: "running",
      tipo: args.tipo,
      desde: args.desde,
      hasta: args.hasta,
      rfc: args.rfc,
    });
  });

  handlers.set("cfdi_download_status", async (input) => {
    const jobId = String(input.jobId ?? "");
    const job = jobStore.get(jobId);
    if (!job) {
      throw new Error(`Job no encontrado: ${jobId}`);
    }
    return json(job);
  });

  handlers.set("cfdi_sync_status", async () => {
    const last = jobStore.lastCompleted();
    if (!last) {
      return text("Sin descargas completadas en esta sesión.");
    }
    return json({
      lastCompletedAt: last.finishedAt,
      lastDownload: {
        rfc: last.rfc,
        tipo: last.tipo,
        desde: last.desde,
        hasta: last.hasta,
        accepted: last.result?.accepted ?? 0,
        rejected: last.result?.rejected ?? 0,
        cfdiCount: last.result?.cfdiCount ?? 0,
      },
    });
  });

  // S4 — read-local: metadata + raw XML desde los zips locales (nunca el
  // backend). El índice se (re)construye bajo demanda desde los zips y se
  // cachea en disco (A3); el detail lee el zip puntual.
  const cfdiDownloadsDir = deps.cfdiLocalDir ?? defaultDownloadsDir();
  const cfdiIndex = new CfdiIndexStore({
    downloadsDir: cfdiDownloadsDir,
    indexFile: deps.cfdiIndexFile ?? defaultIndexFile(),
    cifrado: deps.cifradoBinario,
  });

  handlers.set("cfdi_local_search", async (input) => {
    const entries = await cfdiIndex.entries();
    const query = String(input.query ?? "");
    const limit = typeof input.limit === "number" ? input.limit : 100;
    const results = searchEntries(entries, query, limit);
    return json({ count: results.length, cfdis: results });
  });

  handlers.set("cfdi_local_detail", async (input) => {
    const uuid = String(input.uuid ?? "").trim();
    if (!uuid) {
      throw new Error("cfdi_local_detail: uuid es requerido");
    }
    const entries = await cfdiIndex.entries();
    const entry = entries.find((e) => e.uuid === uuid);
    if (!entry) {
      throw new Error(`CFDI no encontrado en los zips locales: ${uuid}`);
    }
    return text(await readCfdiXml(cfdiDownloadsDir, entry, deps.cifradoBinario));
  });

  handlers.set("fintecia_efirmas", async () => {
    const efirmas = await (deps.listEfirmas?.() ?? Promise.resolve([]));
    return json({ efirmas });
  });

  handlers.set("fintecia_financials", async (input) => {
    const taxpayerRfc = String(input.taxpayerRfc ?? "");
    const periodKey = resolveFinancialsPeriodKey(input);
    return json(
      await readClient.read("/api/v1/mcp/financials", taxpayerRfc, {
        ...(periodKey ? { periodKey } : {}),
      }),
    );
  });

  handlers.set("fintecia_reconciliation", async (input) => {
    const taxpayerRfc = String(input.taxpayerRfc ?? "");
    return json(await readClient.read("/api/v1/mcp/reconciliation", taxpayerRfc));
  });

  handlers.set("fintecia_risk_report", async (input) => {
    const taxpayerRfc = String(input.taxpayerRfc ?? "");
    return json(await readClient.read("/api/v1/mcp/risk-report", taxpayerRfc));
  });

  handlers.set("fintecia_profile", async () => {
    return json(await readClient.readRaw("/api/v1/mcp/profile"));
  });

  handlers.set("fintecia_facturas_recurrentes", async (input) => {
    const taxpayerRfc = String(input.taxpayerRfc ?? "");
    const action = String(input.action ?? "list");
    // Acciones CRUD id-based sobre el backend (config sincronizada, S4). El
    // store local queda solo para el tracking de `emitted` (emitirFactura) y
    // la migración one-shot (T5).
    const known = ["list", "suggest", "create", "update", "pause", "resume", "delete", "claim", "emit-due", "migrate"];
    if (!known.includes(action)) {
      return json(await recurringClient.list(taxpayerRfc));
    }

    if (action === "list" || action === "suggest") {
      return json(
        await recurringClient.request(action, taxpayerRfc),
      );
    }

    if (action === "emit-due") {
      // Motor único de auto-emisión (S11): emite el lote due con emitirFactura
      // (post-timbrado completo) y claim atómico due→emitted. Con `id` emite
      // solo esa recurrente (aprobación individual / emitir tarde, S8).
      const onlyId =
        typeof input.id === "string" && input.id.trim() !== ""
          ? input.id.trim()
          : undefined;
      return json(await emitDueInvoices(deps, taxpayerRfc, onlyId));
    }

    if (action === "migrate") {
      // Migración one-shot del store local → backend (S6), idempotente.
      const store = deps.recurringStore ?? new FileRecurringStore();
      const migrated = await migrateRecurring({
        loadState: () => store.load(),
        create: (payload) =>
          recurringClient.create(taxpayerRfc, payload as unknown as Record<string, unknown>),
        isMigrated: fileIsMigrated,
        markMigrated: fileMarkMigrated,
      });
      return json({ ok: true, migrated });
    }

    if (action === "create") {
      const prefill = input.prefill as RecurringInvoicePrefill | undefined;
      const extra: Record<string, unknown> = {
        receptorRfc: String(input.receptorRfc ?? "").toUpperCase(),
        receptorNombre: typeof input.receptorNombre === "string" ? input.receptorNombre : undefined,
        codigoPostal: typeof input.codigoPostal === "string" ? input.codigoPostal : undefined,
        regimenFiscalReceptor:
          typeof input.regimenFiscalReceptor === "string" ? input.regimenFiscalReceptor : undefined,
        usoCfdi: typeof input.usoCfdi === "string" ? input.usoCfdi : undefined,
        concepto: input.concepto ?? prefill?.conceptos[0]?.descripcion ?? "",
        // `averageAmount` es el alias del flujo de detección (confirm).
        monto: input.monto ?? input.averageAmount,
        frequency:
          input.frequency ??
          frequencyFromIntervalDays(Number(input.intervalDays ?? 30)),
        dayOfMonth: input.dayOfMonth ?? 15,
        autoEmit: input.autoEmit === true,
        end: input.end,
        prefill,
      };
      const created = await recurringClient.request("create", taxpayerRfc, extra);
      // S9 — evento de adopción: el usuario programó una recurrente.
      const createdId = (created as { recurring?: { id?: string } })?.recurring?.id;
      deps.emit?.("recurring_invoice_created", { id: createdId });
      return json(created);
    }

    if (action === "update") {
      const extra: Record<string, unknown> = { id: String(input.id ?? "") };
      if (input.monto !== undefined) extra.monto = input.monto;
      if (input.concepto !== undefined) extra.concepto = input.concepto;
      if (input.frequency !== undefined) extra.frequency = input.frequency;
      if (input.dayOfMonth !== undefined) extra.dayOfMonth = input.dayOfMonth;
      if (input.autoEmit !== undefined) extra.autoEmit = input.autoEmit === true;
      if (input.end !== undefined) extra.end = input.end;
      if (input.receptorNombre !== undefined) extra.receptorNombre = input.receptorNombre;
      if (input.prefill !== undefined) extra.prefill = input.prefill;
      return json(await recurringClient.request("update", taxpayerRfc, extra));
    }

    // pause | resume | delete | claim → solo `id`.
    const id = String(input.id ?? "");
    const result = await recurringClient.request(action, taxpayerRfc, { id });
    // S9 — modos de fallo (leading indicator de churn).
    if (action === "pause") deps.emit?.("recurring_paused", { id });
    if (action === "delete") deps.emit?.("recurring_deleted", { id });
    return json(result);
  });

  handlers.set("fintecia_auto_download", async (input) => {
    // La orquestación (run-now/status/set-frequency/set-enabled/get) vive UNA
    // vez en `autoDownloadAction()` — el tool es un adapter fino.
    const result = await autoDownloadAction(deps.autoDownload, {
      action:
        input.action === "run-now" || input.action === "status"
          ? (input.action as "run-now" | "status")
          : undefined,
      rfc: typeof input.rfc === "string" ? input.rfc : undefined,
      enabled: typeof input.enabled === "boolean" ? input.enabled : undefined,
      frequencyHours:
        typeof input.frequencyHours === "number" ? input.frequencyHours : undefined,
    });
    return json(result);
  });

  handlers.set("fintecia_tax_summary", async (input) => {
    const taxpayerRfc = String(input.taxpayerRfc ?? "");
    const periodKey = String(input.periodo ?? "");
    return json(
      await readClient.read("/api/v1/mcp/tax-summary", taxpayerRfc, { periodKey }),
    );
  });

  handlers.set("fintecia_transactions", async (input) => {
    const taxpayerRfc = String(input.taxpayerRfc ?? "");
    const { taxpayerRfc: _t, ...filters } = input;
    return json(await readClient.read("/api/v1/mcp/transactions", taxpayerRfc, filters));
  });

  handlers.set("fintecia_risk_check", async (input) => {
    const taxpayerRfc = String(input.taxpayerRfc ?? "");
    return json(
      await readClient.read("/api/v1/mcp/risk-check", taxpayerRfc, {
        rfc: String(input.rfc ?? ""),
      }),
    );
  });

  handlers.set("fintecia_deductibility", async (input) => {
    const taxpayerRfc = String(input.taxpayerRfc ?? "");
    return json(await readClient.read("/api/v1/mcp/deductibility", taxpayerRfc));
  });

  handlers.set("fintecia_pedir_factura", async (input) => {
    const taxpayerRfc = String(input.taxpayerRfc ?? "");
    // El mensaje pre-escrito lo genera el backend reusando el motor de
    // `mensaje-pedir-factura` (FEP #204 S2); acá solo se reenvía el caso.
    const extra: Record<string, unknown> = { escenario: String(input.escenario ?? "") };
    if (typeof input.usoCfdi === "string") extra.usoCfdi = input.usoCfdi;
    if (typeof input.proveedorRfc === "string") extra.proveedorRfc = input.proveedorRfc;
    if (typeof input.proveedorNombre === "string") extra.proveedorNombre = input.proveedorNombre;
    if (typeof input.monto === "number") extra.monto = input.monto;
    if (typeof input.fecha === "string") extra.fecha = input.fecha;
    return json(await readClient.read("/api/v1/mcp/pedir-factura", taxpayerRfc, extra));
  });

  handlers.set("cfdi_emitir", async (input) => {
    const factura = toFacturarInput(input);
    // Razón social EXACTA del emisor desde el perfil fiscal (best-effort): si
    // el backend no la tiene, `facturar` cae al CN del CSD. No aborta por esto.
    const emisorNombre = await resolverRazonSocial(
      () => readClient.readRaw("/api/v1/mcp/profile"),
      factura.emisorRfc,
    );
    if (emisorNombre) {
      factura.emisorNombre = emisorNombre;
    }
    const idempotencyKey =
      typeof input.idempotencyKey === "string" && input.idempotencyKey.trim() !== ""
        ? input.idempotencyKey.trim()
        : undefined;

    const result = await emitirFactura(factura, idempotencyKey, {
      facturarDeps: {
        loadFiel: (rfc, tipo) => fielProvider.load(rfc, tipo),
        stamp: makeStampViaBackend({
          baseUrl: deps.uploadBaseUrl ?? "",
          taxpayerRfc: factura.emisorRfc,
          getAuthToken: deps.getAuthToken ?? (async () => null),
          fetchFn: deps.fetchFn,
        }),
        emitidosStore:
          deps.emitidosStore ?? new FileEmitidosStore(undefined, deps.cifradoBinario),
      },
      folioStore,
      idempotencyStore: deps.idempotencyStore ?? new FileIdempotencyStore(),
      recurringStore,
      emit: deps.emit,
      backend: {
        baseUrl: deps.uploadBaseUrl,
        getAuthToken: deps.getAuthToken,
        fetchFn: deps.fetchFn,
      },
    });

    if (result.idempotentReplay) {
      return json({
        uuid: result.uuid,
        total: result.total,
        status: "timbre_ok",
        idempotentReplay: true,
      });
    }

    // El PDF se escribe junto al XML (mismo mes/uuid, .pdf) — presentación del tool.
    let pdfPath: string | null = null;
    let pdfError = result.pdfError;
    if (result.pdf) {
      try {
        pdfPath = result.localPath.replace(/\.xml$/, ".pdf");
        await writeFile(pdfPath, result.pdf, { mode: 0o600 });
      } catch (e) {
        pdfError = (e as Error).message;
      }
    }

    return json({
      uuid: result.uuid,
      status: "timbre_ok",
      emisorRfc: factura.emisorRfc,
      receptorRfc: factura.receptor.rfc,
      total: result.extracto.total,
      serie: result.serie,
      folio: result.folio,
      localPath: result.localPath,
      pdfPath,
      pdfError,
      emailStatus: result.emailStatus,
      emailError: result.emailError,
      uploadStatus: result.uploadStatus,
      uploadError: result.uploadError,
    });
  });

  // ── Registrar pago (FEP #251 S7): emite el REC del pago de una factura PPD ──
  handlers.set("fintecia_registrar_pago", async (input) => {
    const emisorRfc = String(input.emisorRfc ?? "").trim().toUpperCase();
    const facturaPpdUuid = String(input.facturaPpdUuid ?? "").trim();
    const emitidosStore =
      deps.emitidosStore ?? new FileEmitidosStore(undefined, deps.cifradoBinario);

    // Resuelve la factura PPD emitida LOCALMENTE (el mismo store donde
    // `procesarCfdiEmitido` la guardó) para derivar régimen/exportación/lugar
    // de expedición, que no viven en el schema del tool (igual que el endpoint
    // webapp `/api/registrar-pago`).
    const factura = facturaPpdUuid
      ? await findFacturaPpd(emitidosStore, facturaPpdUuid)
      : null;
    if (!factura) {
      throw new Error(
        `No se encontró la factura PPD ${facturaPpdUuid} para registrar el pago.`,
      );
    }

    // Razón social EXACTA del emisor (perfil fiscal) — best-effort, igual que
    // `cfdi_emitir`; si no está, `registrarPago` cae al CN del CSD.
    const emisorNombre = await resolverRazonSocial(
      () => readClient.readRaw("/api/v1/mcp/profile"),
      emisorRfc,
    );

    // Normaliza fecha "YYYY-MM-DD" (input date) a la precisión de segundos que
    // exige el SAT para FechaPago — mismo criterio que `/api/registrar-pago`.
    const fechaPagoRaw = String(input.fechaPago ?? "").trim();
    const fechaPago = /^\d{4}-\d{2}-\d{2}$/.test(fechaPagoRaw)
      ? `${fechaPagoRaw}T00:00:00`
      : fechaPagoRaw;

    // Idempotencia por pago: un retry del mismo pago hace replay (no re-emite
    // el REC); un pago distinto (fecha/monto/forma) obtiene su propio key.
    const idempotencyKey = `pago:${facturaPpdUuid}:${fechaPago}:${String(input.formaDePagoP ?? "")}:${Number(input.monto)}`;

    const result = await registrarPago(
      {
        emisorRfc,
        emisorRegimenFiscal: factura.emisorRegimenFiscal,
        ...(emisorNombre ? { emisorNombre } : {}),
        facturaPpdUuid,
        idempotencyKey,
        pago: {
          fechaPago,
          formaDePagoP: String(input.formaDePagoP ?? ""),
          monedaP: String(input.monedaP ?? "MXN"),
          monto: Number(input.monto),
          ...(input.numOperacion != null
            ? { numOperacion: String(input.numOperacion) }
            : {}),
          ...(input.tipoCambioP != null
            ? { tipoCambioP: Number(input.tipoCambioP) }
            : {}),
        },
        exportacion: factura.exportacion ?? "01",
        lugarExpedicion: factura.lugarExpedicion ?? "",
      },
      {
        loadFiel: (rfc, tipo) => fielProvider.load(rfc, tipo),
        loadFacturaPpd: makeLoadFacturaPpd(emitidosStore),
        pagosPrevios: makePagosPrevios(emitidosStore),
        stamp: makeStampViaBackend({
          baseUrl: deps.uploadBaseUrl ?? "",
          taxpayerRfc: emisorRfc,
          getAuthToken: deps.getAuthToken ?? (async () => null),
          fetchFn: deps.fetchFn,
        }),
        emitidosStore,
        idempotency: deps.idempotencyStore ?? new FileIdempotencyStore(),
        nextFolio: (rfc) => folioStore.nextFolio(rfc),
      },
    );

    if (result.idempotentReplay) {
      return json({ idempotentReplay: true, uuid: result.uuid });
    }
    return json({
      idempotentReplay: false,
      uuid: result.uuid,
      status: "timbre_ok",
      facturaPpdUuid,
      localPath: result.localPath,
    });
  });

  // ── Catálogo de clientes (FEP #220 S1) → backend /api/v1/mcp/clients ────
  const clientAction = (
    input: Record<string, unknown>,
    action: string,
  ): Promise<unknown> => {
    const taxpayerRfc = String(input.taxpayerRfc ?? "");
    const { taxpayerRfc: _t, action: _a, ...rest } = input;
    const body: Record<string, unknown> = { action, ...rest };
    return readClient.read("/api/v1/mcp/clients", taxpayerRfc, body);
  };

  handlers.set("fintecia_clients", async (input) => {
    const query = typeof input.query === "string" ? input.query.trim() : "";
    return json(
      await clientAction(input, query ? "search" : "list"),
    );
  });

  handlers.set("fintecia_client_create", async (input) => {
    return json(await clientAction(input, "create"));
  });

  handlers.set("fintecia_client_update", async (input) => {
    return json(await clientAction(input, "update"));
  });

  handlers.set("fintecia_client_delete", async (input) => {
    return json(await clientAction(input, "delete"));
  });

  // Candidatos a clientes desde los CFDI emitidos locales (sin backend).
  // Deriva + dedupe contra los RFCs ignorados en UNA fuente (`derivarCandidatos`),
  // igual que la webapp (que además excluye los ya registrados).
  handlers.set("fintecia_client_candidates", async () => {
    const entries = await cfdiIndex.entries();
    const ignored = await ignoredCandidates.list();
    return json({ candidates: derivarCandidatos(entries, ignored) });
  });

  // Genera la solicitud de CSD (.sdg) desde la e-firma local (BYO-CSD, sin
  // Java/Certifica). Guarda la .key como CSD pendiente (NUNCA se expone al
  // agente) y escribe el .sdg en Downloads para subirlo a CertiSAT Web.
  handlers.set("csd_generar_solicitud", async (input) => {
    const rfc = String(input.rfc ?? "").trim().toUpperCase();
    const sucursal = String(input.sucursal ?? "").trim();
    const contrasena = String(input.contrasena ?? "");
    if (!rfc || !sucursal || !contrasena) {
      return text("csd_generar_solicitud: se requieren rfc, sucursal y contrasena.");
    }
    try {
      const archivos = await solicitudCsd(
        { rfc, sucursal, contrasena },
        { loadFiel: (r, tipo) => fielProvider.load(r, tipo) },
      );
      // La .key (privada) se guarda local como CSD pendiente; no se expone.
      if (deps.fielStore) {
        await deps.fielStore.storeCsdKey(rfc, derToPem(archivos.key, "ENCRYPTED PRIVATE KEY"));
      }
      const sdgPath = join(deps.cfdiLocalDir ?? defaultDownloadsDir(), archivos.nombreSdg);
      await writeFile(sdgPath, archivos.sdg);

      return text(
        `Solicitud de CSD generada para ${rfc}.\n\n` +
          `- .sdg guardado en: ${sdgPath}\n` +
          `- Sube ese .sdg a CertiSAT Web para obtener el .cer (~24 h).\n` +
          `- La llave privada (.key) quedó guardada localmente (CSD pendiente).\n` +
          `- Cuando tengas el .cer, cárgalo en la webapp (Identidad fiscal) para completar el CSD y facturar.`,
      );
    } catch (err) {
      return text(
        `csd_generar_solicitud falló: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });

  // Everything else keeps a stub until its task lands.
  for (const name of [] as string[]) {
    if (!handlers.has(name)) handlers.set(name, stub(name));
  }

  return handlers;
}

/**
 * Background download + upload orchestration. Lazy-imports the nodecfdi seam
 * so jest (which loads handlers.ts) never pulls nodecfdi at runtime.
 */
async function runDownloadJob(
  job: DownloadJob,
  material: FielMaterial,
  args: DownloadArgs,
  ctx: { deps: HandlerDeps; jobStore: JobStore },
): Promise<void> {
  const { deps, jobStore } = ctx;

  // Ensure the taxpayer is linked in Fintecia before uploading (S3: "vincular
  // cuenta↔taxpayer(RFC) [crear o unirse]"). The upload endpoint resolves the
  // taxpayer by RFC and returns 404 when it doesn't exist. Idempotent (join or
  // no-op when already linked); a failure here surfaces as a 404 on upload.
  if (deps.uploadBaseUrl) {
    const idToken = await (deps.getAuthToken?.() ?? Promise.resolve(null));
    if (idToken) {
      try {
        await fetch(`${deps.uploadBaseUrl}/api/v1/mcp/taxpayer/link`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            rfc: args.rfc,
            razonSocial: extractRazonSocial(material.cer) ?? undefined,
            ...linkIdentityPayload(getInstallId(), getInstallRef()),
          }),
        });
      } catch {
        // best-effort: the upload will surface the real error
      }
    }
  }

  const artifactStore =
    deps.artifactStore ?? new FileDownloadArtifactStore(undefined, deps.cifradoBinario);
  const requestKey = buildRequestKey(args.rfc, args.desde, args.hasta);

  const tipos: DescargaTipo[] =
    args.tipo === "ambos" ? ["emitidos", "recibidos"] : [args.tipo];

  // Inject a test double when provided; otherwise lazy-load the nodecfdi seam
  // (kept out of jest's import graph).
  const client: DescargaClientPort =
    deps.descargaClient ??
    new (await import("./sat/descarga.js")).DescargaClient({
      onPhase: (phase: DownloadPhase) => jobStore.update(job.jobId, { phase }),
    });

  const all: string[] = [];
  for (const tipo of tipos) {
    // Retry without re-downloading: reuse packages persisted by a prior run
    // whose upload failed (the SAT limits re-downloads, so they must survive).
    const persisted = await artifactStore.load(requestKey, tipo);
    if (persisted.length > 0) {
      all.push(...persisted);
      continue;
    }
    const zips = await client.descargar(
      material,
      { desde: args.desde, hasta: args.hasta },
      tipo,
    );
    // Persist to disk BEFORE upload (L22): a failed upload must not lose the
    // real SAT download.
    for (let i = 0; i < zips.length; i++) {
      await artifactStore.save(requestKey, tipo, i, zips[i]);
    }
    all.push(...zips);
  }

  // Activation telemetry: the SAT download phase finished. `cfdi_downloaded` is
  // the PQL / aha proxy — the agent completed a download with the
  // locally-configured e-firma (never delivered). The "first" qualifier is a
  // backend/BigQuery aggregation (first occurrence per install-id), since the
  // stateless MCP cannot know about prior sessions. See flujo-adquisicion §2.
  deps.emit?.("download_completed", { jobId: job.jobId, packages: all.length });
  deps.emit?.("cfdi_downloaded", { jobId: job.jobId });

  // No packages → nothing to upload; complete the job as an empty result.
  if (all.length === 0) {
    jobStore.update(job.jobId, {
      status: "completed",
      phase: "upload",
      finishedAt: new Date().toISOString(),
      result: { accepted: 0, rejected: 0, cfdiCount: 0 },
      itemCount: 0,
    });
    return;
  }

  jobStore.update(job.jobId, { phase: "upload" });
  const uploadResult = await uploadBatch(deps, args.rfc, all);

  // Activation telemetry: the CFDI upload to the backend succeeded.
  deps.emit?.("upload_completed", {
    jobId: job.jobId,
    accepted: uploadResult.accepted,
    rejected: uploadResult.rejected.length,
    cfdiCount: uploadResult.totalFiles,
  });

  jobStore.update(job.jobId, {
    status: "completed",
    phase: "upload",
    finishedAt: new Date().toISOString(),
    result: {
      accepted: uploadResult.accepted,
      rejected: uploadResult.rejected.length,
      cfdiCount: uploadResult.totalFiles,
    },
    itemCount: uploadResult.totalFiles,
  });

  // KEEP the downloaded packages on disk after upload. The upload "success"
  // is too coarse a signal: the backend pipeline (accounting) runs
  // asynchronously AFTER the upload and can still fail (e.g. 0 journal
  // entries). Keeping the zip lets a retry re-upload without re-downloading
  // from the SAT (which limits re-downloads). Cleanup is a later concern —
  // data safety beats disk hygiene here.
}

async function uploadBatch(
  deps: HandlerDeps,
  taxpayerRfc: string,
  zips: string[],
): Promise<{ accepted: number; rejected: UploadRejection[]; totalFiles: number }> {
  if (!deps.uploadBaseUrl) {
    throw new Error("uploadBaseUrl no configurado (definí FINTECIA_API_URL)");
  }
  const idToken = await (deps.getAuthToken?.() ?? Promise.resolve(null));
  if (!idToken) {
    throw new Error("No autenticado: falta el idToken (loopback / fintecia_login)");
  }
  const client = new UploadClient({
    baseUrl: deps.uploadBaseUrl,
    idToken,
    fetchFn: deps.fetchFn,
  });

  let accepted = 0;
  let totalFiles = 0;
  const rejected: UploadRejection[] = [];

  // Unzip + parse + extract cada CFDI local; el backend recibe SOLO el extracto
  // (S3), nunca el XML ni los campos de firma. Un zip corrupto o un XML no-CFDI
  // se reporta como rechazado, sin abortar el lote.
  const cfdis: unknown[] = [];
  for (const zip of zips) {
    let xmls: Array<{ name: string; xml: string }>;
    try {
      xmls = await unzipBase64Zip(zip);
    } catch (err) {
      rejected.push({
        folioFiscal: null,
        reason: `zip inválido: ${(err as Error).message}`,
      });
      continue;
    }
    totalFiles += xmls.length;
    for (const { name, xml } of xmls) {
      try {
        cfdis.push(extractoFromXml(xml));
      } catch (err) {
        rejected.push({
          folioFiscal: null,
          reason: `${name}: ${(err as Error).message}`,
        });
      }
    }
  }

  if (cfdis.length > 0) {
    const result = await client.uploadExtractos({ taxpayerRfc, cfdis });
    accepted = result.accepted;
    rejected.push(...result.rejected);
  }
  return { accepted, rejected, totalFiles };
}

/**
 * Controlador de la auto-descarga opt-in (mcp #21): mantiene un handle mutable
 * del loop para que el runtime pueda arrancarlo/detenerlo cuando la config
 * cambia (UI o tool). El trigger (autoDownloadTrigger.ts) invoca
 * `runDownloadJob` — la descarga real, con la e-firma local. Un fallo se
 * reporta por telemetry sin detener el loop.
 */
export interface AutoDownloadController {
  getSettings(): AutoDownloadSettings;
  apply(settings: AutoDownloadSettings): AutoDownloadSettings;
  stop(): void;
  /**
   * Dispara UNA descarga inmediata (issue #257). Sin `rfc` usa el trigger
   * actual (respeta `enabledRfcs`); con `rfc` descarga solo ese contribuyente
   * (default T-1). La descarga es fire-and-forget: los jobs quedan en el
   * store y se observan vía `getStatus()`.
   */
  runNow(rfc?: string): Promise<void>;
  /** Estado actual (idle/running + última corrida + historial reciente). */
  getStatus(): DownloadStatus;
}

export function createAutoDownloadController(
  deps: HandlerDeps,
  opts: { daysBack?: number } = {},
): AutoDownloadController {
  let loop: AutoDownloadLoop | null = null;
  let settings: AutoDownloadSettings = readAutoDownloadSettings();
  // Store ESTABLE (issue #257): el historial de corridas sobrevive al
  // stop→start del loop (apply re-crea el trigger pero reusa el store).
  const jobStore = deps.jobStore ?? new InMemoryJobStore();

  const makeTrigger = (): (() => Promise<void>) =>
    createAutoDownloadTrigger(
      deps,
      (job, material, args) => runDownloadJob(job, material, args, { deps, jobStore }),
      { ...opts, enabledRfcs: new Set(settings.enabledRfcs) },
    );

  // El trigger actual refleja `settings` (los enabledRfcs del momento).
  let trigger = makeTrigger();

  const apply = (next: AutoDownloadSettings): AutoDownloadSettings => {
    loop?.stop();
    loop = null;
    settings = next;
    trigger = makeTrigger();
    if (settings.enabledRfcs.length > 0) {
      loop = startAutoDownload(
        { enabled: true, frequencyHours: settings.frequencyHours },
        trigger,
        { onError: (err) => deps.emit?.("auto_download_error", { error: String(err) }) },
      );
    }
    return settings;
  };

  // Descarga inmediata (#257): sin RFC usa el trigger actual (respeta
  // enabledRfcs); con RFC dispara solo ese contribuyente (default T-1).
  const runNow = async (rfc?: string): Promise<void> => {
    if (rfc && rfc.trim() !== "") {
      const oneOff = createAutoDownloadTrigger(
        deps,
        (job, material, args) => runDownloadJob(job, material, args, { deps, jobStore }),
        { ...opts, enabledRfcs: new Set([rfc.trim().toUpperCase()]) },
      );
      await oneOff();
      return;
    }
    await trigger();
  };

  const getStatus = (): DownloadStatus => summarizeDownloadStatus(jobStore.recent());

  // Arranque inicial según la config persistida (sin RFC habilitados → sin loop).
  apply(settings);

  return {
    getSettings: () => settings,
    apply,
    stop: () => {
      loop?.stop();
      loop = null;
    },
    runNow,
    getStatus,
  };
}

/**
 * Descarga puntual de los CFDI (emitidos + recibidos) de un RFC — disparada
 * tras el desbloqueo de premium (auto-track). La e-firma ya está local (se usó
 * para el challenge); acá se descarga el periodo reciente y se sube al backend
 * (mismo flujo que la auto-descarga mcp #21). Sin material o sin `uploadBaseUrl`
 * es un no-op silencioso (best-effort: el usuario puede descargar manualmente).
 */
export async function triggerDownloadForRfc(
  deps: HandlerDeps,
  rfc: string,
  opts: { daysBack?: number } = {},
): Promise<void> {
  const daysBack = opts.daysBack ?? 30;
  const hasta = new Date().toISOString().slice(0, 10);
  const desde = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const jobStore = deps.jobStore ?? new InMemoryJobStore();
  const fielProvider = deps.fielProvider ?? new InMemoryFielProvider();
  const material = await fielProvider.load(rfc).catch(() => null);
  if (!material) return;

  const args: DownloadArgs = { tipo: "ambos", desde, hasta, rfc };
  const job = jobStore.create({ tipo: "ambos", desde, hasta, rfc });
  await runDownloadJob(job, material, args, { deps, jobStore });
}
