// No imports: themeCss.ts calls in here, and fork/colorFile.ts imports themeCss.ts.

let sheet: CSSStyleSheet | null = null;

/** The colour file's adopted sheet, created on first use and kept after every other sheet. */
export function forkColorSheet(): CSSStyleSheet {
  if (sheet === null) sheet = new CSSStyleSheet();
  keepForkColorSheetLast();
  return sheet;
}

/**
 * Adopted sheets cascade in array order after the document's own, so the colour file's sheet
 * goes last to win over the theme's at equal specificity. themeCss.ts calls this when it adds
 * the theme's sheet.
 */
export function keepForkColorSheetLast(): void {
  if (sheet === null || document.adoptedStyleSheets.at(-1) === sheet) return;
  const current = sheet;
  document.adoptedStyleSheets = [
    ...document.adoptedStyleSheets.filter((other) => other !== current),
    current,
  ];
}
