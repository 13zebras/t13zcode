/**
 * The fork's stream colours (13Z-891): every `--fork-*` variable `apps/web/src/fork/fork.css`
 * defines, in order and grouped, with the owner's description and the default for dark and light
 * themes. The values are the owner's, exactly as written; never round or convert them.
 * `fork/streamColors.test.ts` in apps/web checks that fork.css matches this list.
 */
export interface ForkPaletteEntry {
  readonly name: `--fork-${string}`;
  readonly description: string;
  readonly dark: string;
  readonly light: string;
}

export interface ForkPaletteGroup {
  readonly title: string;
  readonly entries: ReadonlyArray<ForkPaletteEntry>;
}

export const forkPalette: ReadonlyArray<ForkPaletteGroup> = [
  {
    title: "Work log",
    entries: [
      {
        name: "--fork-work-read",
        description: "Read file",
        dark: "hsl(200 100% 55%)",
        light: "hsl(212 100% 36%)",
      },
      {
        name: "--fork-work-edit",
        description: "Edit / change file",
        dark: "hsl(300 100% 60%)",
        light: "hsl(270 85% 46%)",
      },
      {
        name: "--fork-work-run",
        description: "Run command",
        dark: "hsl(30 100% 60%)",
        light: "hsl(26 100% 34%)",
      },
      {
        name: "--fork-work-search",
        description: "Search code",
        dark: "hsl(335 100% 60%)",
        light: "hsl(328 90% 40%)",
      },
      {
        name: "--fork-work-web",
        description: "Web search or fetch",
        dark: "hsl(180 100% 50%)",
        light: "hsl(190 100% 27%)",
      },
      {
        name: "--fork-work-tool",
        description: "Other tools (MCP, integrations)",
        dark: "hsl(45 100% 58%)",
        light: "hsl(48 100% 27%)",
      },
      {
        name: "--fork-work-agent",
        description: "Subagent row",
        dark: "hsl(135 75% 58%)",
        light: "hsl(140 80% 26%)",
      },
      {
        name: "--fork-work-thinking",
        description: "Thought / Thinking",
        dark: "hsl(280 100% 70%)",
        light: "hsl(292 40% 42%)",
      },
      {
        name: "--fork-work-todo",
        description: "Tasks row",
        dark: "hsl(345 100% 68%)",
        light: "hsl(245 75% 50%)",
      },
    ],
  },
  {
    title: "Replies",
    entries: [
      {
        name: "--fork-reply-commentary",
        description:
          "Short notes between tool calls (the final answer keeps your theme's text colour)",
        dark: "hsl(225 30% 80%)",
        light: "hsl(225 25% 35%)",
      },
      {
        name: "--fork-reply-heading",
        description: "Headings, list markers, quote bar, table header",
        dark: "hsl(267 100% 73%)",
        light: "hsl(262 85% 45%)",
      },
      {
        name: "--fork-reply-strong",
        description: "Bold text",
        dark: "hsl(40 100% 60%)",
        light: "hsl(32 100% 31%)",
      },
      {
        name: "--fork-reply-code",
        description: "Inline code",
        dark: "hsl(335 100% 65%)",
        light: "hsl(334 90% 40%)",
      },
      {
        name: "--fork-reply-code-bg",
        description: "Inline code background",
        dark: "color-mix(in oklab, var(--fork-reply-code) 15%, transparent)",
        light: "color-mix(in oklab, var(--fork-reply-code) 15%, transparent)",
      },
      {
        name: "--fork-reply-link",
        description: 'Links, and the "Worked for…" row you can open',
        dark: "hsl(190 100% 60%)",
        light: "hsl(208 100% 38%)",
      },
      {
        name: "--fork-path",
        description: "File paths and file links",
        dark: "hsl(180 100% 56%)",
        light: "hsl(176 100% 24%)",
      },
      {
        name: "--fork-reply-hr",
        description: "Divider lines (---)",
        dark: "var(--contrast-muted-foreground)",
        light: "var(--color-border)",
      },
      {
        name: "--fork-answer-edge",
        description: "Edge beside the final answer",
        dark: "var(--fork-reply-heading)",
        light: "var(--fork-reply-heading)",
      },
      {
        name: "--fork-turn-fold-line",
        description: 'Line under "Worked for…"',
        dark: "color-mix(in oklab, var(--color-border) 80%, transparent)",
        light: "color-mix(in oklab, var(--color-border) 80%, transparent)",
      },
    ],
  },
  {
    title: "Boxes in the stream",
    entries: [
      {
        name: "--fork-user-bg",
        description: "Your prompts",
        dark: "hsl(230 100% 17%)",
        light: "hsl(218 95% 90%)",
      },
      {
        name: "--fork-user-accent",
        description: "Edge of your prompts",
        dark: "hsl(215 100% 60%)",
        light: "hsl(218 95% 38%)",
      },
      {
        name: "--fork-automation-bg",
        description: 'Prompt sent by a scheduled task ("Automation")',
        dark: "hsl(38 80% 15%)",
        light: "hsl(42 100% 85%)",
      },
      {
        name: "--fork-automation-accent",
        description: "Its icon, label and edge",
        dark: "hsl(45 100% 62%)",
        light: "hsl(32 100% 28%)",
      },
      {
        name: "--fork-agent-bg",
        description: "Subagent pane, delegated-thread card, message from another agent",
        dark: "hsl(120 100% 8%)",
        light: "hsl(135 60% 88%)",
      },
      {
        name: "--fork-agent-accent",
        description: "Their title, icon and edge",
        dark: "hsl(120 75% 65%)",
        light: "hsl(140 80% 26%)",
      },
      {
        name: "--fork-plan-bg",
        description: "Proposed plan card",
        dark: "hsl(258 65% 13%)",
        light: "hsl(262 90% 94%)",
      },
      {
        name: "--fork-plan-accent",
        description: "Its title and edge",
        dark: "hsl(265 100% 75%)",
        light: "hsl(262 85% 45%)",
      },
      {
        name: "--fork-request-bg",
        description: "Cards that wait for you: secret, link, feedback",
        dark: "hsl(318 75% 10%)",
        light: "hsl(322 90% 93%)",
      },
      {
        name: "--fork-request-accent",
        description: "Their title, edge, both buttons' outline, and the second button's text",
        dark: "hsl(322 100% 65%)",
        light: "hsl(322 90% 36%)",
      },
      {
        name: "--fork-request-button-bg",
        description: 'Their main button ("Enter secret"): background',
        dark: "hsl(318 75% 18%)",
        light: "hsl(322 90% 86%)",
      },
      {
        name: "--fork-request-button-text",
        description: "Their main button: text",
        dark: "hsl(322 100% 90%)",
        light: "hsl(322 90% 24%)",
      },
      {
        name: "--fork-code-bg",
        description: "Code block background",
        dark: "hsl(232 30% 11%)",
        light: "hsl(230 30% 95%)",
      },
      {
        name: "--fork-code-border",
        description: "Code block edge",
        dark: "color-mix(in oklab, var(--fork-reply-heading) 22%, transparent)",
        light: "color-mix(in oklab, var(--fork-reply-heading) 22%, transparent)",
      },
    ],
  },
  {
    title: "Where you type",
    entries: [
      {
        name: "--fork-composer-code",
        description: "Inline code",
        dark: "var(--fork-reply-code)",
        light: "var(--fork-reply-code)",
      },
      {
        name: "--fork-composer-code-bg",
        description: "Inline code background",
        dark: "var(--fork-reply-code-bg)",
        light: "var(--fork-reply-code-bg)",
      },
      {
        name: "--fork-composer-marker",
        description: "List numbers and bullets",
        dark: "var(--fork-reply-heading)",
        light: "var(--fork-reply-heading)",
      },
    ],
  },
  {
    title: "Status and outcomes",
    entries: [
      {
        name: "--fork-status-done",
        description: "✓ done, exit 0, passed",
        dark: "hsl(152 70% 52%)",
        light: "hsl(155 85% 26%)",
      },
      {
        name: "--fork-status-active",
        description: '◉ in progress, "Running…"',
        dark: "hsl(180 100% 65%)",
        light: "hsl(218 90% 45%)",
      },
      {
        name: "--fork-status-failed",
        description: "✗ failed, exit 1",
        dark: "hsl(355 100% 60%)",
        light: "hsl(356 80% 42%)",
      },
      {
        name: "--fork-status-warning",
        description: "Waiting for approval",
        dark: "hsl(45 100% 56%)",
        light: "hsl(36 100% 31%)",
      },
      {
        name: "--fork-status-pending",
        description: "○ not started",
        dark: "hsl(260 6% 62%)",
        light: "hsl(330 15% 45%)",
      },
    ],
  },
  {
    title: "Notification sounds",
    entries: [
      {
        name: "--fork-sound-on",
        description: "Sidebar speaker button while notification sounds are on",
        dark: "hsl(130 85% 52%)",
        light: "hsl(140 90% 27%)",
      },
      {
        name: "--fork-sound-muted",
        description: "Sidebar speaker button while notification sounds are muted",
        dark: "hsl(355 100% 64%)",
        light: "hsl(356 85% 44%)",
      },
    ],
  },
  {
    title: "Usage limits",
    entries: [
      {
        name: "--fork-usage-bar-antigravity",
        description:
          "Antigravity bars (initial: the account's accent colour, or the provider's own)",
        dark: "initial",
        light: "initial",
      },
      {
        name: "--fork-usage-bar-claudeAgent",
        description: "Claude bars (initial: the account's accent colour, or the provider's own)",
        dark: "initial",
        light: "initial",
      },
      {
        name: "--fork-usage-bar-codex",
        description: "Codex bars (initial: the account's accent colour, or the provider's own)",
        dark: "initial",
        light: "initial",
      },
      {
        name: "--fork-usage-bar-opencode",
        description: "OpenCode bars (initial: the account's accent colour, or the provider's own)",
        dark: "initial",
        light: "initial",
      },
      {
        name: "--fork-usage-bar-pi",
        description: "Pi bars (initial: the account's accent colour, or the provider's own)",
        dark: "initial",
        light: "initial",
      },
      {
        name: "--fork-usage-bar-opacity",
        description: "How solid the bars' colour is",
        dark: "35%",
        light: "35%",
      },
      {
        name: "--fork-usage-left",
        description: "Percentage in thread details while plenty is left",
        dark: "hsl(190 100% 60%)",
        light: "hsl(208 100% 38%)",
      },
      {
        name: "--fork-usage-details-fill",
        description: "Filled part of a usage bar in thread details",
        dark: "hsl(240 5% 23%)",
        light: "color-mix(in oklab, var(--color-foreground) 10%, transparent)",
      },
      {
        name: "--fork-usage-details-tick",
        description: "Pace marker line on a usage bar in thread details",
        dark: "hsl(355 100% 25%)",
        light: "color-mix(in oklab, var(--color-foreground) 50%, transparent)",
      },
    ],
  },
  {
    title: "Menus",
    entries: [
      {
        name: "--fork-menu-hover",
        description: "Hovered or highlighted item in right-click and dropdown menus",
        dark: "color-mix(in srgb, var(--contrast-foreground) 12%, transparent)",
        light: "color-mix(in srgb, var(--contrast-foreground) 8%, transparent)",
      },
      {
        name: "--fork-menu-hover-destructive",
        description: "Hovered or highlighted destructive item (such as Delete) in menus",
        dark: "color-mix(in srgb, var(--destructive) 16%, transparent)",
        light: "color-mix(in srgb, var(--destructive) 12%, transparent)",
      },
    ],
  },
  {
    title: "Not colours, but worth tuning",
    entries: [
      {
        name: "--fork-work-chip",
        description: "How strong the tint behind each work-log icon is",
        dark: "18%",
        light: "14%",
      },
      {
        name: "--fork-work-row-gap",
        description: "Space between work-log rows, so the icon chips do not touch",
        dark: "4px",
        light: "4px",
      },
      {
        name: "--fork-agent-card-space",
        description: "Space above and below a subagent or delegated-thread card",
        dark: "8px",
        light: "8px",
      },
      {
        name: "--fork-answer-space-above",
        description: "Space above the final answer",
        dark: "32px",
        light: "32px",
      },
      {
        name: "--fork-answer-indent",
        description: "Space between the final answer's edge and its text",
        dark: "24px",
        light: "24px",
      },
      {
        name: "--fork-code-space",
        description: "Space above and below a code block in a reply",
        dark: "1rem",
        light: "1rem",
      },
      {
        name: "--fork-composer-fade",
        description: "Height of the fade above where you type",
        dark: "32px",
        light: "32px",
      },
    ],
  },
];

/** Every entry of `forkPalette`, in order. */
export const forkPaletteEntries: ReadonlyArray<ForkPaletteEntry> = forkPalette.flatMap(
  (group) => group.entries,
);
