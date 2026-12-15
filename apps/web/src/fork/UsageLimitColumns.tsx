// The fork's layout for the usage limits: one column, or two on a wide page. The left column
// fills to the bottom of the page before anything goes right.
import { Children, type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";

const ITEM_GAP = 24;
const TWO_COLUMNS_MIN_WIDTH = 650 + 96 + 650;
const PAGE_BOTTOM_PADDING = 24;

const stackHeight = (heights: readonly number[]) =>
  heights.reduce((sum, height) => sum + height + ITEM_GAP, -ITEM_GAP);

/** How many items the left column holds. All of them means one column. */
export function leftColumnCount(heights: readonly number[], pageHeight: number): number {
  let count = 1;
  while (count < heights.length && stackHeight(heights.slice(0, count + 1)) <= pageHeight) count++;
  // Two full columns scroll. Move items left while that makes the page shorter.
  while (count < heights.length) {
    const right = stackHeight(heights.slice(count));
    if (right <= pageHeight || stackHeight(heights.slice(0, count + 1)) >= right) break;
    count++;
  }
  return count;
}

/** `className` styles each column. Every child must render exactly one element. */
export function UsageLimitColumns({
  className,
  children,
}: {
  readonly className: string;
  readonly children: ReactNode;
}) {
  const items = Children.toArray(children);
  const rootRef = useRef<HTMLDivElement>(null);
  const [leftCount, setLeftCount] = useState(items.length);
  const left = items.slice(0, leftCount);
  const right = items.slice(leftCount);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the items and the scroll viewport before paint and on resize to place the column break
  useLayoutEffect(() => {
    const root = rootRef.current;
    const viewport = root?.closest('[data-slot="scroll-area-viewport"]');
    if (!root || !viewport) return;
    const elements = Array.from(root.children).flatMap((column) => Array.from(column.children));
    const measure = () => {
      const top =
        root.getBoundingClientRect().top -
        viewport.getBoundingClientRect().top +
        viewport.scrollTop;
      setLeftCount(
        root.clientWidth < TWO_COLUMNS_MIN_WIDTH
          ? elements.length
          : leftColumnCount(
              elements.map((element) => element.getBoundingClientRect().height),
              viewport.clientHeight - top - PAGE_BOTTOM_PADDING,
            ),
      );
    };
    measure();
    return observeResize([viewport, root, ...elements], measure);
  });

  const columnClass = cn("max-w-[800px] flex-1", className);
  return (
    <div ref={rootRef} className="flex items-start gap-24">
      <div className={columnClass}>{left}</div>
      {right.length > 0 && <div className={columnClass}>{right}</div>}
    </div>
  );
}
