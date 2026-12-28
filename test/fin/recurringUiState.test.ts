import { describe, expect, test } from "bun:test";
import { deriveUiState, endOfMonth } from "../../src/fin/recurringUiState.js";

function d(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`);
}

describe("deriveUiState (vocabulario unificado S3)", () => {
  test("pausada gana sobre todo", () => {
    expect(deriveUiState({ paused: true, estado: "emitted" }, d("2027-01-10"))).toBe("pausada");
    expect(deriveUiState({ paused: true, estado: "due", nextDueDate: "2027-01-15" }, d("2027-01-10"))).toBe("pausada");
  });

  test("activa cuando no hay ciclo pendiente (emitted)", () => {
    expect(deriveUiState({ paused: false, estado: "emitted", nextDueDate: "2027-02-15" }, d("2027-01-10"))).toBe("activa");
  });

  test("pendiente de aprobación dentro del buffer del mes de vencimiento", () => {
    expect(
      deriveUiState({ paused: false, estado: "due", nextDueDate: "2027-01-15" }, d("2027-01-15")),
    ).toBe("pendiente");
    expect(
      deriveUiState({ paused: false, estado: "due", nextDueDate: "2027-01-15" }, d("2027-01-31")),
    ).toBe("pendiente");
  });

  test("vencida pasada el fin del mes de vencimiento (buffer S13)", () => {
    expect(
      deriveUiState({ paused: false, estado: "due", nextDueDate: "2027-01-15" }, d("2027-02-01")),
    ).toBe("vencida");
  });

  test("due sin nextDueDate → pendiente (defensivo)", () => {
    expect(deriveUiState({ paused: false, estado: "due" }, d("2027-01-10"))).toBe("pendiente");
  });
});

describe("endOfMonth", () => {
  test("último día del mes", () => {
    expect(endOfMonth("2027-01-15").toISOString()).toBe("2027-01-31T00:00:00.000Z");
    expect(endOfMonth("2027-02-15").toISOString()).toBe("2027-02-28T00:00:00.000Z");
    expect(endOfMonth("2028-02-15").toISOString()).toBe("2028-02-29T00:00:00.000Z");
  });
});
