import { describe, expect, it } from "vitest";
import { backgroundProblem, imageType, MAX_BACKGROUND_BYTES } from "./background-image";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

describe("imagen de fondo", () => {
  it("reconoce PNG, JPG y WebP por su contenido", () => {
    expect(imageType(png)).toBe("image/png");
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(imageType(webp)).toBe("image/webp");
    expect(imageType(new TextEncoder().encode("GIF89a"))).toBeNull();
  });

  it("rechaza otros formatos y las que pesan demasiado", () => {
    expect(backgroundProblem(png)).toBeNull();
    expect(backgroundProblem(new TextEncoder().encode("<svg>"))).toBe("format");
    const big = new Uint8Array(MAX_BACKGROUND_BYTES + 1);
    big.set(png);
    expect(backgroundProblem(big)).toBe("tooBig");
  });
});
