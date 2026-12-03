import { RateLimiter } from "../../src/onboard/ratelimit.js";

describe("RateLimiter", () => {
  it("permite hasta max requests y luego bloquea", () => {
    let now = 0;
    const rl = new RateLimiter(2, 1000, () => now);

    expect(rl.allow()).toBe(true);
    expect(rl.allow()).toBe(true);
    expect(rl.allow()).toBe(false); // tercer intento dentro de la ventana
  });

  it("vuelve a permitir tras la ventana", () => {
    let now = 0;
    const rl = new RateLimiter(1, 1000, () => now);

    expect(rl.allow()).toBe(true);
    expect(rl.allow()).toBe(false);

    now = 1001; // la ventana pasó
    expect(rl.allow()).toBe(true);
  });

  it("los hits viejos se purgan (no acumula sin límite)", () => {
    let now = 0;
    const rl = new RateLimiter(2, 1000, () => now);

    rl.allow(); // now=0
    rl.allow(); // now=0
    expect(rl.allow()).toBe(false);

    now = 2000; // mucho después
    expect(rl.allow()).toBe(true); // la ventana vieja se purgó
  });
});
