import { forkPalette, type ForkPaletteEntry } from "./palette.ts";

/** The colour file the owner edits, in the server's state directory (fork/FORK.md, "Stream colours"). */
export const COLOR_FILE_NAME = "t13z-colors.css";
/** The reference copy beside it, rewritten at every server start and never read. */
export const COLOR_FILE_DEFAULTS_NAME = "t13z-colors.defaults.css";

const COLOR_FILE_HEADER = `/*
  t13z Code colours

  Edit a value and save: the open app updates within a second, with no restart.
  The comment above each line keeps its default. ${COLOR_FILE_DEFAULTS_NAME}, next to
  this file, has every default untouched, including colours added after this file was made.

  Dark themes are under .dark, light themes under :root:not(.dark).
  Any other CSS may go below. It is applied like a theme's custom CSS, after it, so it wins.
  Remote files are refused: no @import or image-set(), and url() only with data: or #id.
  To start again from the defaults, delete this file and restart the app.
*/`;

const DEFAULTS_HEADER = `/*
  t13z Code colours: the built-in defaults

  Rewritten every time the app starts, and never read by it. Your colours are in
  ${COLOR_FILE_NAME}, next to this file: copy any line you need from here into it.
*/`;

function block(selector: string, value: (entry: ForkPaletteEntry) => string): string {
  const groups = forkPalette.map((group) =>
    [
      `  /* ---- ${group.title} ---- */`,
      ...group.entries.flatMap((entry) => [
        `  /* ${entry.description}: default ${value(entry)} */`,
        `  ${entry.name}: ${value(entry)};`,
      ]),
    ].join("\n"),
  );
  return `${selector} {\n${groups.join("\n\n")}\n}`;
}

function render(header: string): string {
  return [
    header,
    block(".dark", (entry) => entry.dark),
    block(":root:not(.dark)", (entry) => entry.light),
  ].join("\n\n");
}

/** What the server writes to a new colour file: every colour at its default. */
export function renderColorFile(): string {
  return `${render(COLOR_FILE_HEADER)}\n`;
}

/** The reference copy's content. */
export function renderColorFileDefaults(): string {
  return `${render(DEFAULTS_HEADER)}\n`;
}
