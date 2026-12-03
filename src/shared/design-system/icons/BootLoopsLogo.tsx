import { forwardRef } from "react";
import type { IconProps } from "./createDecorativeIcon";

/** BootLoops' harness mark: a stem with two stacked loops, drawn for Buzz. */
export const BootLoopsLogoArtwork = forwardRef<SVGSVGElement, IconProps>(
  function BootLoopsLogoArtwork({ size = "1em", ...props }, ref) {
    return (
      // biome-ignore lint/a11y/noSvgWithoutTitle: the public gateway supplies accessibility semantics.
      <svg
        ref={ref}
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        viewBox="0 0 32 32"
        xmlns="http://www.w3.org/2000/svg"
        {...props}
      >
        <path d="M9 4v24" />
        <path d="M9 4h8a6 6 0 0 1 0 12H9" />
        <path d="M9 16h10a6 6 0 0 1 0 12H9" />
      </svg>
    );
  },
);
