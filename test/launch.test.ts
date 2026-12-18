import { describe, test, expect } from "bun:test";
import {
  classifyLaunch,
  shouldOpenBrowser,
  type LaunchMode,
  type StdinStat,
} from "../src/launch.js";

const fifo: StdinStat = { isFIFO: () => true, isSocket: () => false };
const socket: StdinStat = { isFIFO: () => false, isSocket: () => true };
const notFifo: StdinStat = { isFIFO: () => false, isSocket: () => false };

describe("classifyLaunch", () => {
  test("TTY → interactive (terminal / double-click console)", () => {
    expect(classifyLaunch(true, fifo)).toBe("interactive" satisfies LaunchMode);
    expect(classifyLaunch(true, null)).toBe("interactive" satisfies LaunchMode);
  });

  test("stdin pipe (FIFO) sin TTY → agent (host MCP por stdio)", () => {
    expect(classifyLaunch(false, fifo)).toBe("agent" satisfies LaunchMode);
  });

  test("stdin socket sin TTY → agent (host MCP con stdio sobre sockets)", () => {
    expect(classifyLaunch(false, socket)).toBe("agent" satisfies LaunchMode);
  });

  test("stdin no-FIFO ni socket sin TTY (cerrado / /dev/null) → interactive (double-click GUI)", () => {
    expect(classifyLaunch(false, notFifo)).toBe("interactive" satisfies LaunchMode);
    expect(classifyLaunch(false, null)).toBe("interactive" satisfies LaunchMode);
  });
});

describe("shouldOpenBrowser", () => {
  test("solo abre en modo interactive", () => {
    expect(shouldOpenBrowser("interactive", {})).toBe(true);
    expect(shouldOpenBrowser("agent", {})).toBe(false);
  });

  test("FINTECIA_NO_BROWSER=1 lo suprime (headless/CI)", () => {
    expect(shouldOpenBrowser("interactive", { FINTECIA_NO_BROWSER: "1" })).toBe(false);
    expect(shouldOpenBrowser("interactive", { FINTECIA_NO_BROWSER: "true" })).toBe(false);
  });
});
