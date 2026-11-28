import { describe, expect, it } from "vite-plus/test";

import { renderColorFile, renderColorFileDefaults } from "@t3tools/shared/fork/colorFile";
import { forkPaletteEntries } from "@t3tools/shared/fork/palette";
import { themeCssLoadsRemoteFiles } from "@t3tools/shared/themeCss";

const blockOf = (css: string, selector: string) => {
  const start = css.indexOf(`\n${selector} {\n`);
  expect(start).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("\n}", start));
};

describe("colour file", () => {
  it("lists each colour with its description and default above it", () => {
    const dark = blockOf(renderColorFile(), ".dark");
    expect(dark).toContain(
      "  /* Read file: default hsl(200 100% 55%) */\n  --fork-work-read: hsl(200 100% 55%);",
    );
    expect(dark).toContain("  /* ---- Work log ---- */");
  });

  it("has every palette entry once per appearance", () => {
    for (const css of [renderColorFile(), renderColorFileDefaults()]) {
      const dark = blockOf(css, ".dark");
      const light = blockOf(css, ":root:not(.dark)");
      for (const entry of forkPaletteEntries) {
        expect(dark).toContain(`  ${entry.name}: ${entry.dark};`);
        expect(light).toContain(`  ${entry.name}: ${entry.light};`);
      }
    }
  });

  it("passes the checks a theme's custom CSS gets", () => {
    expect(themeCssLoadsRemoteFiles(renderColorFile())).toBe(false);
    expect(themeCssLoadsRemoteFiles(renderColorFileDefaults())).toBe(false);
  });
});
