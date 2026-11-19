import { describe, expect, it } from "vitest";
import {
  backgroundProblem,
  backgroundSharpness,
  imageType,
  MAX_BACKGROUND_BYTES,
} from "./background-image";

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

  it("calcula cuánto se estira la imagen para cubrir la pantalla", () => {
    const screen = { width: 2880, height: 1620 };
    const small = backgroundSharpness({ width: 736, height: 414 }, screen);
    expect(small.level).toBe("blurry");
    expect(small.stretch).toBeCloseTo(3.91, 1);
    expect(backgroundSharpness({ width: 2560, height: 1440 }, screen).level).toBe("soft");
    expect(backgroundSharpness({ width: 3840, height: 2160 }, screen).level).toBe("sharp");
    // Una imagen angosta se estira por el alto.
    expect(backgroundSharpness({ width: 4000, height: 800 }, screen).stretch).toBeCloseTo(2.03, 1);
  });
});
