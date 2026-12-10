// Metro config para NativeWind v5 (CSS vía react-native-css).
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");
const { withNativewind } = require("nativewind/metro");

/** @type {import('expo/metro-config').MetroConfig} */
const config = withNativewind(getDefaultConfig(__dirname), { input: "./src/global.css" });

// Web: Metro resuelve `@firebase/auth` al build `react-native` (dist/rn), que NO
// trae `signInWithPopup` (popup/redirect) → `auth/argument-error`. Forzamos el
// build browser (dist/esm) para la plataforma web vía ruta absoluta (el subpath
// no está en el `exports` map, así que no se resuelve por nombre). El MISMIO
// build corre en prod y local; la plataforma nativa no usa este flujo.
const AUTH_BROWSER_ENTRY = path.resolve(
  __dirname,
  "node_modules/@firebase/auth/dist/esm/index.js",
);

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === "web" && moduleName === "@firebase/auth") {
    return { filePath: AUTH_BROWSER_ENTRY, type: "sourceFile" };
  }
  return defaultResolveRequest
    ? defaultResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
