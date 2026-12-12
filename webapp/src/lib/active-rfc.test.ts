import { resolveActiveRfc } from './active-rfc';

// jsdom no expone localStorage en jest-expo; shim mínimo para el test.
const store = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};

describe('resolveActiveRfc', () => {
  afterEach(() => {
    store.clear();
  });

  it('usa el param cuando viene', () => {
    expect(resolveActiveRfc('abc831011xyz')).toBe('ABC831011XYZ');
  });

  it('cae al localStorage cuando el param está vacío', () => {
    store.set('fintecia:activeTaxpayerRfc', 'RONG871124TLA');
    expect(resolveActiveRfc(undefined)).toBe('RONG871124TLA');
    expect(resolveActiveRfc('')).toBe('RONG871124TLA');
    expect(resolveActiveRfc(null)).toBe('RONG871124TLA');
  });

  it('devuelve vacío sin param ni storage', () => {
    expect(resolveActiveRfc(undefined)).toBe('');
  });
});
