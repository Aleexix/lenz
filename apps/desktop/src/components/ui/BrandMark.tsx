import mark from "@/assets/brand/lenz-mark-white.svg";

/**
 * Isotipo de Lenz pintado con el color del texto (`currentColor`): se ve en temas
 * oscuros y claros sin cambiar de archivo. El SVG se usa como máscara.
 */
export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`block aspect-[432/356] bg-current ${className}`}
      style={{
        maskImage: `url(${mark})`,
        maskSize: "contain",
        maskRepeat: "no-repeat",
        maskPosition: "center",
      }}
    />
  );
}
