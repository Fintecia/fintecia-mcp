#!/usr/bin/env node
// Version gate para la webapp (desacoplada del binario, Fase OTA). La versión
// debe ser semver y estar consistente en tres lugares:
//   - webapp/package.json
//   - webapp/package-lock.json
//   - webapp/app.json  (expo.version)
//
// Falla rápido si se bumpeó uno y no los otros (el bump real se hace con
// `scripts/bump-webapp-version.sh`).

import { readFileSync } from "node:fs";

const read = (p) =>
  JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));

const pkg = read("../webapp/package.json");
const lock = read("../webapp/package-lock.json");
const app = read("../webapp/app.json");

const version = pkg.version;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

if (typeof version !== "string" || !SEMVER_RE.test(version)) {
  console.error(`FAIL: webapp/package.json version "${version}" no es semver.`);
  process.exit(1);
}

const lockVersion = lock.version ?? lock.packages?.[""]?.version;
if (lockVersion !== version) {
  console.error(
    `FAIL: webapp/package-lock.json version "${lockVersion}" != webapp/package.json version "${version}". ` +
      `Corré \`bash scripts/bump-webapp-version.sh ${version}\`.`,
  );
  process.exit(1);
}

const expoVersion = app.expo?.version;
if (expoVersion !== version) {
  console.error(
    `FAIL: webapp/app.json expo.version "${expoVersion}" != webapp/package.json version "${version}". ` +
      `Corré \`bash scripts/bump-webapp-version.sh ${version}\`.`,
  );
  process.exit(1);
}

console.log(`OK: webapp version ${version} consistente (package.json + lockfile + app.json).`);
