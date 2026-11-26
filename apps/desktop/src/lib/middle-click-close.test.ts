import type { MouseEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { middleClickClose } from "./middle-click-close";

const event = (button: number) => {
  const e = { button, preventDefault: vi.fn(), stopPropagation: vi.fn() };
  return e as unknown as MouseEvent & typeof e;
};

describe("middleClickClose", () => {
  it("cierra con el clic medio y evita el desplazamiento automático", () => {
    const close = vi.fn();
    const props = middleClickClose(close);
    const down = event(1);
    props.onMouseDown(down);
    expect(down.preventDefault).toHaveBeenCalled();
    props.onAuxClick(event(1));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("ignora los otros botones", () => {
    const close = vi.fn();
    const props = middleClickClose(close);
    const down = event(0);
    props.onMouseDown(down);
    props.onAuxClick(event(2));
    expect(down.preventDefault).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });
});
