/** 12 lines at 1.625rem (26px) line-height + 0.5rem (8px) vertical padding. */
export const FORK_ANNOTATION_COMMENT_MAX_HEIGHT = 320;

// Appended after themeSheet in PickPreload's shadow root; !important overrides PickPreload's inline styles.
export const forkAnnotationStyles = `
:host {
  --text-xs: 0.8125rem;
  --text-xs--line-height: 1.125rem;
  --text-sm: 0.9375rem;
  --text-sm--line-height: 1.375rem;
}

[data-fork-annotation-editor] {
  --text-xs: 0.9375rem;
  --text-xs--line-height: 1.375rem;
  --text-sm: 1.0625rem;
  --text-sm--line-height: 1.625rem;
  --text-lg: 1.1875rem;
  --text-lg--line-height: 1.75rem;
  width: min(28rem, calc(100vw - 1rem));
}

/* Reset inherited host scrollbar properties so Chromium honors ::-webkit-scrollbar width. */
[data-fork-annotation-editor],
[data-fork-annotation-editor] * {
  scrollbar-color: auto;
  scrollbar-width: auto;
}

[data-fork-annotation-editor] > :not([data-fork-annotation-style-panel]) {
  flex-shrink: 0;
}

[data-fork-annotation-editor] textarea:not(.sr-only) {
  min-height: 2.125rem;
  max-height: ${FORK_ANNOTATION_COMMENT_MAX_HEIGHT}px;
  line-height: 1.625rem;
  padding-block: 0.25rem;
  padding-right: 0.25rem;
}

[data-fork-annotation-style-panel] {
  flex: 0 1 auto;
  min-height: 0;
  max-height: 320px;
}

[data-fork-annotation-style-panel] label {
  min-height: 2.125rem;
  grid-template-columns: 6.75rem minmax(0, 1fr);
}

[data-fork-annotation-style-panel] label > :is(input, select, div),
[data-fork-annotation-style-panel] input[data-unit] {
  height: 2.125rem;
}

[data-fork-annotation-style-panel] input[data-unit] {
  padding-right: 2.375rem !important;
}

[data-fork-annotation-dimensions] {
  grid-template-columns: 6.75rem minmax(0, 1fr) !important;
}

[data-fork-annotation-dimensions] > div:first-child {
  grid-auto-rows: 2.125rem;
  gap: 3px;
  align-items: center;
}

[data-fork-annotation-dimensions] button {
  height: 2.875rem !important;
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
