/** 7 lines at 24px line-height + 8px vertical padding + 2px border/slack (up from 4 lines / 96px). */
export const FORK_ANNOTATION_COMMENT_MAX_HEIGHT = 178;

// Appended after themeSheet in PickPreload's shadow root; !important overrides PickPreload's inline styles.
export const forkAnnotationStyles = `
[data-fork-annotation-editor] {
  --text-xs: 14px;
  --text-xs--line-height: 20px;
  --text-sm: 16px;
  --text-sm--line-height: 24px;
  width: min(414px, calc(100vw - 16px));
}

[data-fork-annotation-editor] > :not([data-fork-annotation-style-panel]) {
  flex-shrink: 0;
}

[data-fork-annotation-editor] textarea:not(.sr-only) {
  min-height: 32px;
  max-height: ${FORK_ANNOTATION_COMMENT_MAX_HEIGHT}px;
  line-height: 24px;
  padding-block: 4px;
  padding-right: 4px;
}

[data-fork-annotation-style-panel] {
  flex: 0 1 auto;
  min-height: 0;
  max-height: 244px;
}

[data-fork-annotation-style-panel] label {
  min-height: 32px;
  grid-template-columns: 100px minmax(0, 1fr);
}

[data-fork-annotation-style-panel] label > :is(input, select, div),
[data-fork-annotation-style-panel] input[data-unit] {
  height: 32px;
}

[data-fork-annotation-style-panel] input[data-unit] {
  padding-right: 36px !important;
}

[data-fork-annotation-dimensions] {
  grid-template-columns: 100px minmax(0, 1fr) !important;
}

[data-fork-annotation-dimensions] > div:first-child {
  grid-auto-rows: 32px;
  gap: 3px;
  align-items: center;
}

[data-fork-annotation-dimensions] button {
  height: 44px !important;
}

[data-fork-annotation-editor] *::-webkit-scrollbar,
[data-fork-annotation-editor]::-webkit-scrollbar {
  width: 5px;
  height: 5px;
}

[data-fork-annotation-editor] *::-webkit-scrollbar-track,
[data-fork-annotation-editor]::-webkit-scrollbar-track {
  background: transparent;
}

[data-fork-annotation-editor] *::-webkit-scrollbar-thumb,
[data-fork-annotation-editor]::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--t3-muted-foreground) 40%, transparent);
  border-radius: 9999px;
}

[data-fork-annotation-editor] *::-webkit-scrollbar-thumb:hover,
[data-fork-annotation-editor]::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--t3-muted-foreground) 65%, transparent);
}

[data-fork-annotation-editor] *::-webkit-scrollbar-corner,
[data-fork-annotation-editor]::-webkit-scrollbar-corner {
  background: transparent;
}
`;
