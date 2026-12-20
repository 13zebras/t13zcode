import { forkPaletteEntries } from "./palette.ts";
import {
  BUILT_IN_THEMES,
  getThemeColorsForAppearance,
  T3_CODE_DARK_THEME_COLORS,
  T3_CODE_LIGHT_THEME_COLORS,
  type ThemeAppearance,
  type ThemeColors,
} from "../themePalettes.ts";
import { clampRgb, parse, wcagContrast } from "culori";
import { describe, expect, it } from "vite-plus/test";

const TEXT = 4.5;
const EDGE = 3;

// What each colour is read against, as in the owner's mock-up: "canvas" is the theme background,
// "message" the theme's message text (for box backgrounds), anything else another palette colour.
type Against = "canvas" | "message" | `--fork-${string}`;
const CHECKS: ReadonlyArray<
  readonly [variable: `--fork-${string}`, against: Against, min: number]
> = [
  ["--fork-work-read", "canvas", TEXT],
  ["--fork-work-edit", "canvas", TEXT],
  ["--fork-work-run", "canvas", TEXT],
  ["--fork-work-search", "canvas", TEXT],
  ["--fork-work-web", "canvas", TEXT],
  ["--fork-work-tool", "canvas", TEXT],
  ["--fork-work-agent", "canvas", TEXT],
  ["--fork-work-thinking", "canvas", TEXT],
  ["--fork-work-todo", "canvas", TEXT],
  ["--fork-reply-commentary", "canvas", TEXT],
  ["--fork-reply-heading", "canvas", TEXT],
  ["--fork-reply-strong", "canvas", TEXT],
  ["--fork-reply-code", "canvas", TEXT],
  ["--fork-reply-link", "canvas", TEXT],
  ["--fork-path", "canvas", TEXT],
  ["--fork-turn-start-time", "canvas", TEXT],
  ["--fork-user-bg", "message", TEXT],
  ["--fork-user-accent", "--fork-user-bg", EDGE],
  ["--fork-automation-bg", "message", TEXT],
  ["--fork-automation-accent", "--fork-automation-bg", TEXT],
  ["--fork-agent-bg", "message", TEXT],
  ["--fork-agent-accent", "--fork-agent-bg", TEXT],
  ["--fork-plan-bg", "message", TEXT],
  ["--fork-plan-accent", "--fork-plan-bg", TEXT],
  ["--fork-request-bg", "message", TEXT],
  ["--fork-request-accent", "--fork-request-bg", TEXT],
  ["--fork-request-button-text", "--fork-request-button-bg", TEXT],
  ["--fork-code-bg", "message", TEXT],
  ["--fork-status-done", "canvas", TEXT],
  ["--fork-status-active", "canvas", TEXT],
  ["--fork-status-failed", "canvas", TEXT],
  ["--fork-status-warning", "canvas", TEXT],
  ["--fork-status-pending", "canvas", TEXT],
  ["--fork-sound-on", "canvas", TEXT],
  ["--fork-sound-muted", "canvas", TEXT],
  ["--fork-usage-left", "canvas", TEXT],
];

/**
 * Owner's values that fall short on a built-in theme, kept as they are by the owner's decision
 * (fork/FORK.md, "Stream colours"). Written as `<theme> <appearance> <variable> on <against>`.
 */
const KNOWN_EXCEPTIONS: ReadonlyArray<string> = [
  "grove dark --fork-work-search on canvas", // 4.45:1
  "grove dark --fork-status-failed on canvas", // 4.25:1
  "ember dark --fork-status-failed on canvas", // 4.497:1
];

const THEMES: ReadonlyArray<readonly [string, ThemeAppearance, ThemeColors]> = [
  ["t3-code", "light", T3_CODE_LIGHT_THEME_COLORS],
  ["t3-code", "dark", T3_CODE_DARK_THEME_COLORS],
  ...BUILT_IN_THEMES.flatMap((theme) =>
    (["light", "dark"] as const).flatMap((appearance) => {
      const colors = getThemeColorsForAppearance(theme, appearance);
      return colors ? [[theme.id, appearance, colors] as const] : [];
    }),
  ),
];

function color(text: string) {
  const parsed = parse(text);
  if (parsed === undefined) throw new Error(`Not a colour: ${text}`);
  return clampRgb(parsed);
}

function paletteValue(name: string, appearance: ThemeAppearance): string {
  const entry = forkPaletteEntries.find((candidate) => candidate.name === name);
  if (entry === undefined) throw new Error(`Not in the palette: ${name}`);
  return entry[appearance];
}

function shortfalls(): string[] {
  const found: string[] = [];
  for (const [themeId, appearance, colors] of THEMES) {
    for (const [variable, against, min] of CHECKS) {
      const other =
        against === "canvas"
          ? colors.canvas
          : against === "message"
            ? colors.messageForeground
            : paletteValue(against, appearance);
      const ratio = wcagContrast(color(paletteValue(variable, appearance)), color(other));
      if (ratio < min) found.push(`${themeId} ${appearance} ${variable} on ${against}`);
    }
  }
  return found;
}

describe("stream colour contrast on the built-in themes", () => {
  it("covers every colour in the palette", () => {
    const measured = new Set(CHECKS.flatMap(([variable, against]) => [variable, against]));
    const colours = forkPaletteEntries
      .filter((entry) => !/^[\d.]+(?:%|px|rem)$/.test(entry.dark))
      // A value built from another variable follows that variable and is not measured itself.
      .filter((entry) => !entry.dark.includes("var(") && !entry.light.includes("var("))
      // `initial` hands the choice to the code that reads the variable.
      .filter((entry) => entry.dark !== "initial")
      .map((entry) => entry.name);
    expect(colours.filter((name) => !measured.has(name))).toEqual([]);
  });

  it("checks both appearances of every built-in theme", () => {
    expect(THEMES.length).toBe(2 + BUILT_IN_THEMES.length * 2);
  });

  it("reaches 4.5:1 for text and 3:1 for edges, apart from the named exceptions", () => {
    expect(shortfalls()).toEqual(KNOWN_EXCEPTIONS);
  });
});
