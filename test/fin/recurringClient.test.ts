import { describe, expect, test } from "bun:test";
import {
  RecurringClient,
  RecurringNotFoundError,
  RecurringConflictError,
  RecurringUnauthenticatedError,
} from "../../src/fin/recurringClient.js";

type FetchCall = { url: string; init?: RequestInit };

function makeClient(
  responses: Array<{ status: number; body: unknown }>,
  opts: { token?: string | null } = {},
) {
  const calls: FetchCall[] = [];
  const token = opts.token === undefined ? "test-token" : opts.token;
  let i = 0;
  const client = new RecurringClient({
    baseUrl: "https://api.example",
    getAuthToken: async () => token,
    fetchFn: (async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      const r = responses[Math.min(i, responses.length - 1)];
      i += 1;
      return {
        ok: r.status >= 200 && r.status < 300,
        status: r.status,
        json: async () => r.body,
      } as Response;
    }) as typeof fetch,
  });
  return { client, calls };
}

describe("RecurringClient", () => {
  test("list POSTea {taxpayerRfc, action:'list'} con Bearer y devuelve el body", async () => {
    const { client, calls } = makeClient([{ status: 200, body: { recurring: [] } }]);
    const res = await client.list("XAXX010101000");
    expect(res).toEqual({ recurring: [] });
    expect(calls[0].url).toBe("https://api.example/api/v1/mcp/recurring-invoices");
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body).toEqual({ taxpayerRfc: "XAXX010101000", action: "list" });
    expect(calls[0].init?.headers).toMatchObject({ authorization: "Bearer test-token" });
  });

  test("create mergea el payload en el body", async () => {
    const { client, calls } = makeClient([{ status: 200, body: { recurring: { id: "r1" } } }]);
    await client.create("XAXX010101000", { receptorRfc: "AAA010101AAA", monto: 100 });
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body).toEqual({
      taxpayerRfc: "XAXX010101000",
      action: "create",
      receptorRfc: "AAA010101AAA",
      monto: 100,
    });
  });

  test("update/pause/resume/delete/claim agregan id", async () => {
    const { client, calls } = makeClient(Array(5).fill({ status: 200, body: { ok: true } }));
    await client.update("R", "r1", { monto: 5 });
    await client.pause("R", "r1");
    await client.resume("R", "r1");
    await client.delete("R", "r1");
    await client.claim("R", "r1");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ taxpayerRfc: "R", action: "update", id: "r1", monto: 5 });
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ taxpayerRfc: "R", action: "pause", id: "r1" });
    expect(JSON.parse(String(calls[4].init?.body))).toEqual({ taxpayerRfc: "R", action: "claim", id: "r1" });
  });

  test("404 → RecurringNotFoundError", async () => {
    const { client } = makeClient([{ status: 404, body: { error: "x" } }]);
    await expect(client.delete("R", "r1")).rejects.toBeInstanceOf(RecurringNotFoundError);
  });

  test("409 → RecurringConflictError", async () => {
    const { client } = makeClient([{ status: 409, body: { error: "x" } }]);
    await expect(client.claim("R", "r1")).rejects.toBeInstanceOf(RecurringConflictError);
  });

  test("sin token → RecurringUnauthenticatedError (sin fetch)", async () => {
    const { client, calls } = makeClient([], { token: null });
    await expect(client.list("R")).rejects.toBeInstanceOf(RecurringUnauthenticatedError);
    expect(calls).toHaveLength(0);
  });

  test("500 → Error genérico", async () => {
    const { client } = makeClient([{ status: 500, body: { error: "x" } }]);
    await expect(client.list("R")).rejects.toThrow(/failed: 500/);
  });
});
