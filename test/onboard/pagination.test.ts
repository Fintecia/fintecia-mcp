import { describe, expect, it } from "bun:test";
import {
  LIST_PAGE_SIZE,
  nextVisibleCount,
  hasMore,
  sliceToLimit,
} from "../../src/onboard/server.js";

// Lógica pura de paginación de los listados HTML del onboarding (#259).
// La UI inyecta LIST_PAGE_SIZE en el script del navegador; estas funciones
// son la fuente de verdad del cálculo de "Mostrar más".
describe("onboard pagination (listados HTML)", () => {
  it("LIST_PAGE_SIZE es un entero positivo", () => {
    expect(Number.isInteger(LIST_PAGE_SIZE)).toBe(true);
    expect(LIST_PAGE_SIZE).toBeGreaterThan(0);
  });

  it("nextVisibleCount revela una página más sin pasarse del total", () => {
    expect(nextVisibleCount(0, 12)).toBe(5);
    expect(nextVisibleCount(5, 12)).toBe(10);
    expect(nextVisibleCount(10, 12)).toBe(12);
  });

  it("nextVisibleCount se queda en el total si ya está todo visible", () => {
    expect(nextVisibleCount(12, 12)).toBe(12);
    expect(nextVisibleCount(20, 12)).toBe(12);
  });

  it("nextVisibleCount respeta un pageSize custom", () => {
    expect(nextVisibleCount(3, 10, 4)).toBe(7);
  });

  it("hasMore dice si quedan items por revelar", () => {
    expect(hasMore(12, 5)).toBe(true);
    expect(hasMore(5, 5)).toBe(false);
  });

  it("sliceToLimit corta al límite sin mutar el arreglo original", () => {
    const items = [1, 2, 3, 4, 5, 6, 7];
    const visible = sliceToLimit(items, 3);
    expect(visible).toEqual([1, 2, 3]);
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
