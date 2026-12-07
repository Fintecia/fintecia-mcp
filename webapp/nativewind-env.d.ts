/// <reference types="react-native-css/types" />

// Declaración de módulos CSS para TypeScript: acepta los imports de
// `global.css` (side-effect) y `*.module.css` (default export con clases).
declare module "*.css" {
  const styles: Record<string, string>;
  export default styles;
}
