import type { SVGProps } from "react";

/** "t13z" in the strokes of the placeholder icon (`assets/fork/icon.svg`). */
export function ForkWordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      // Call sites label upstream's "T3" drawing; this one draws "t13z".
      aria-label={props["aria-label"] === undefined ? undefined : "T13Z"}
      viewBox="-10 -6 272 116"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      stroke="currentColor"
      strokeWidth={20}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 4V84Q12 100 28 100M0 32H30" />
      <path d="M66 18L82 4V100" />
      <path d="M122 4H168L142 44C160 44 172 56 172 72C172 88 160 100 144 100C134 100 125 96 120 88" />
      <path d="M210 32H252L210 100H252" />
    </svg>
  );
}
