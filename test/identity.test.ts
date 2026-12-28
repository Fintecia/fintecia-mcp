import { describe, test, expect } from "bun:test";
import { linkIdentityPayload } from "../src/telemetry/identity.js";

const installId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("linkIdentityPayload (#197 installId ↔ uid ↔ channel)", () => {
  test("incluye installId + channel cuando hay REF", () => {
    expect(linkIdentityPayload(installId, "GA1.1.abc123")).toEqual({
      installId,
      channel: "GA1.1.abc123",
    });
  });

  test("omite channel cuando no hay REF (adquisición directa)", () => {
    expect(linkIdentityPayload(installId, null)).toEqual({ installId });
  });

  test("omite channel cuando el REF es vacío", () => {
    expect(linkIdentityPayload(installId, "")).toEqual({ installId });
  });
});
