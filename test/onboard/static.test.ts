import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ServerResponse } from "node:http";
import { resolveDistFile, tryServeStatic } from "../../src/onboard/static.js";
import { isLoopbackOrigin } from "../../src/onboard/guard.js";

describe("isLoopbackOrigin (anti-CSRF)", () => {
  it("permite sin Origin (cliente no-navegador)", () => {
    expect(isLoopbackOrigin(undefined)).toBe(true);
  });

  it("permite origins loopback", () => {
    expect(isLoopbackOrigin("http://127.0.0.1:8080")).toBe(true);
    expect(isLoopbackOrigin("http://localhost:8080")).toBe(true);
    expect(isLoopbackOrigin("http://[::1]:8080")).toBe(true);
  });

  it("rechaza un Origin externo (cross-site)", () => {
    expect(isLoopbackOrigin("http://evil.com")).toBe(false);
  });

  it("rechaza un Origin inparseable", () => {
    expect(isLoopbackOrigin("not a url")).toBe(false);
  });
});

describe("resolveDistFile", () => {
  it("mapea / → index.html", () => {
    expect(resolveDistFile("/")).toBe("index.html");
  });

  it("mapea /login → login.html", () => {
    expect(resolveDistFile("/login")).toBe("login.html");
  });

  it("mapea assets con extensión tal cual (path exacto)", () => {
    expect(resolveDistFile("/_expo/static/js/web/login-abc.js")).toBe(
      "_expo/static/js/web/login-abc.js",
    );
  });

  it("rechaza path traversal", () => {
    expect(resolveDistFile("/../../etc/passwd")).toBeNull();
    expect(resolveDistFile("/a/../b")).toBeNull();
    expect(resolveDistFile("/x/\0/y")).toBeNull();
  });

  it("rechaza rutas /api/* (endpoints, no archivos estáticos)", () => {
    expect(resolveDistFile("/api/notifications")).toBeNull();
    expect(resolveDistFile("/api/profile")).toBeNull();
  });
});

describe("tryServeStatic", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "static-"));
    mkdirSync(path.join(dir, "_expo", "static", "js"), { recursive: true });
    writeFileSync(path.join(dir, "index.html"), "<html>index</html>");
    writeFileSync(path.join(dir, "login.html"), "<html>login</html>");
    writeFileSync(
      path.join(dir, "_expo", "static", "js", "app.js"),
      "console.log(1)",
    );
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function mockRes() {
    const res: {
      statusCode: number;
      headers: Record<string, string>;
      body: Buffer;
      writeHead(code: number, headers: Record<string, string>): void;
      end(data: Buffer): void;
    } = {
      statusCode: 0,
      headers: {},
      body: Buffer.alloc(0),
      writeHead(code, headers) {
        this.statusCode = code;
        this.headers = headers;
      },
      end(data) {
        this.body = data;
      },
    };
    return res as unknown as ServerResponse;
  }

  it("sirve index.html en /", async () => {
    const res = mockRes();
    const served = await tryServeStatic(dir, "/", res);
    expect(served).toBe(true);
    expect((res as unknown as { statusCode: number }).statusCode).toBe(200);
    expect((res as unknown as { headers: Record<string, string> }).headers["content-type"]).toContain("text/html");
    expect((res as unknown as { body: Buffer }).body.toString()).toBe("<html>index</html>");
  });

  it("sirve login.html en /login", async () => {
    const res = mockRes();
    await tryServeStatic(dir, "/login", res);
    expect((res as unknown as { body: Buffer }).body.toString()).toBe("<html>login</html>");
  });

  it("sirve un asset js con el content-type correcto", async () => {
    const res = mockRes();
    await tryServeStatic(dir, "/_expo/static/js/app.js", res);
    expect((res as unknown as { headers: Record<string, string> }).headers["content-type"]).toContain("javascript");
    expect((res as unknown as { body: Buffer }).body.toString()).toBe("console.log(1)");
  });

  it("hace fallback SPA a index.html para rutas sin HTML propio", async () => {
    const res = mockRes();
    const served = await tryServeStatic(dir, "/catalogs", res);
    expect(served).toBe(true);
    expect((res as unknown as { body: Buffer }).body.toString()).toBe("<html>index</html>");
  });

  it("no responde (false) si el asset no existe", async () => {
    const res = mockRes();
    const served = await tryServeStatic(dir, "/_expo/static/js/missing.js", res);
    expect(served).toBe(false);
    expect((res as unknown as { statusCode: number }).statusCode).toBe(0);
  });
});
