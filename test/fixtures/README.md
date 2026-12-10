# Fixtures de test

## FIEL de test (`fiel.cer` + `fiel.key`)

- RFC: `ABC831011XYZ` (extraído del `x500UniqueIdentifier` del certificado).
- `fiel.cer` — certificado X.509 (PEM), público.
- `fiel.key` — llave privada **PKCS#8 cifrada** (`-----BEGIN ENCRYPTED PRIVATE KEY-----`),
  como una e-firma real del SAT.
- **Contraseña: `test-password`**

Los tests que ejercitan el crypto real (firma, seal, descarga, onboarding) pasan
esa contraseña. La llave cifrada es lo más parecido a una e-firma real (que
siempre va cifrada con su contraseña).
