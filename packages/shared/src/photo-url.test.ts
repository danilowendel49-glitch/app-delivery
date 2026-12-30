import { describe, expect, it } from "vitest";
import { fullPhotoUrl } from "./photo-url";

describe("fullPhotoUrl", () => {
  it("completa a foto guardada como caminho do site", () => {
    expect(fullPhotoUrl("/demo/fotos/a.jpg", "https://site.app/")).toBe("https://site.app/demo/fotos/a.jpg");
  });
  it.each(["https://x.co/a.jpg", "file:///tmp/a.jpg", "data:image/png;base64,AA", "//cdn.co/a.jpg"])("não mexe em %s", (url) => {
    expect(fullPhotoUrl(url, "https://site.app")).toBe(url);
  });
});
