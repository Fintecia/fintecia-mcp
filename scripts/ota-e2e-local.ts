import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { checkForWebappOta } from "../src/ota/client.js";
import { latestOtaCache } from "../src/ota/resolveDist.js";

async function main() {
  // 1. Dist dummy + tarball + manifest (versión 2.0.0, mayor que la seed 1.0.0)
  const base = mkdtempSync(join(tmpdir(), "ota-e2e-"));
  const dist = join(base, "dist");
  mkdirSync(dist);
  writeFileSync(join(dist, "index.html"), "<h1>OTA v2.0.0</h1>\n");
  const tarball = join(base, "webapp-dist.tar.gz");
  execFileSync("tar", ["-czf", tarball, "-C", dist, "."]);
  const sha = createHash("sha256").update(readFileSync(tarball)).digest("hex");
  const manifest = {
    version: "2.0.0",
    sha256: sha,
    url: "http://127.0.0.1:8080/webapp-dist.tar.gz",
  };

  // 2. Servir manifest + tarball en :8080
  const server = createServer((req, res) => {
    if (req.url === "/webapp-manifest.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(manifest));
    } else if (req.url === "/webapp-dist.tar.gz") {
      res.writeHead(200, { "content-type": "application/gzip" });
      res.end(readFileSync(tarball));
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(8080, "127.0.0.1", r));

  // 3. Limpiar estado previo (TTL + cache) para que el check corra
  const cacheVersion = join(homedir(), ".fintecia", "webapp-ota", "2.0.0");
  rmSync(cacheVersion, { recursive: true, force: true });
  rmSync(join(homedir(), ".fintecia", "webapp-ota-check"), { force: true });

  // 4. Correr el cliente OTA apuntando al manifest local
  process.env.FINTECIA_OTA_MANIFEST_URL = "http://127.0.0.1:8080/webapp-manifest.json";
  const updated = await checkForWebappOta();
  console.log("updated:", updated);

  // 5. Verificar cache + contenido extraído
  const cache = latestOtaCache();
  console.log("cache dir:", cache);
  console.log("index.html existe:", cache ? existsSync(join(cache, "index.html")) : false);
  if (cache) {
    console.log("contenido:", readFileSync(join(cache, "index.html"), "utf8").trim());
  }

  // 6. Limpiar
  server.close();
  rmSync(base, { recursive: true, force: true });
  rmSync(cacheVersion, { recursive: true, force: true });
  rmSync(join(homedir(), ".fintecia", "webapp-ota-check"), { force: true });
}

await main();
