// oxlint-disable effecttsgo/node-builtin-import -- a plain test that reads a few source files once.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { forkPalette, forkPaletteEntries } from "@t3tools/shared/fork/palette";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { describe, expect, it } from "vite-plus/test";

import {
  applyStreamColorsGate,
  forkFoldPhases,
  forkReplyPhase,
  STREAM_COLORS_ATTRIBUTE,
} from "./streamColors";
import { FORK_WORK_KINDS } from "./workLogKind";

const sourceDirectory = NodePath.join(import.meta.dirname, "..");
const read = (file: string) => NodeFS.readFileSync(NodePath.join(sourceDirectory, file), "utf8");

const LIGHT_SELECTOR = ":where(:root)";
const DARK_SELECTOR = ":where(:root.dark)";
const GATE = `:root[${STREAM_COLORS_ATTRIBUTE}]`;

/** fork.css from its stream colours heading on, without comments. */
function colourSection(): string {
  const css = read("fork/fork.css");
  const start = css.indexOf("/* ================================ Stream colours");
  expect(start).toBeGreaterThan(-1);
  return css.slice(start).replace(/\/\*[\s\S]*?\*\//g, "");
}

/** The top-level rules of `css` as selector and body, nested blocks kept inside the body. */
function topLevelRules(css: string): Array<{ selector: string; body: string }> {
  const rules: Array<{ selector: string; body: string }> = [];
  let depth = 0;
  let selectorStart = 0;
  let bodyStart = 0;
  for (let index = 0; index < css.length; index++) {
    if (css[index] === "{") {
      if (depth === 0) bodyStart = index + 1;
      depth++;
    } else if (css[index] === "}") {
      depth--;
      if (depth === 0) {
        rules.push({
          selector: css.slice(selectorStart, bodyStart - 1).trim(),
          body: css.slice(bodyStart, index),
        });
        selectorStart = index + 1;
      }
    }
  }
  return rules;
}

function declaredVariables(body: string): Array<readonly [string, string]> {
  return [...body.matchAll(/(--fork-[\w-]+)\s*:\s*([^;]+);/g)].map(
    ([, name, value]) => [name!, value!.trim()] as const,
  );
}

describe("stream colour defaults in fork.css", () => {
  const rules = topLevelRules(colourSection());
  const block = (selector: string) => {
    const matching = rules.filter((rule) => rule.selector === selector);
    expect(matching).toHaveLength(1);
    return declaredVariables(matching[0]!.body);
  };

  it("define every palette variable for light themes, in order, with the palette's value", () => {
    expect(block(LIGHT_SELECTOR)).toEqual(
      forkPaletteEntries.map((entry) => [entry.name, entry.light]),
    );
  });

  it("define every palette variable for dark themes, in order, with the palette's value", () => {
    expect(block(DARK_SELECTOR)).toEqual(
      forkPaletteEntries.map((entry) => [entry.name, entry.dark]),
    );
  });

  it("overrides --code-background on code blocks so wrapped bg-code headers match", () => {
    const matching = rules.filter((rule) => rule.selector.endsWith(".chat-markdown-codeblock"));
    expect(matching).toHaveLength(1);
    expect(matching[0]!.body).toContain("--code-background: var(--fork-code-bg);");
  });

  it("gate every other rule on the attribute and colour it only through variables", () => {
    const colourRules = rules.filter(
      (rule) => rule.selector !== LIGHT_SELECTOR && rule.selector !== DARK_SELECTOR,
    );
    expect(colourRules.length).toBeGreaterThan(0);
    for (const rule of colourRules) {
      for (const selector of rule.selector.split(/,(?![^(]*\))/)) {
        expect(selector.trim().startsWith(GATE), rule.selector).toBe(true);
      }
      expect(rule.body, rule.selector).not.toMatch(
        /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i,
      );
    }
  });
});

describe("the palette", () => {
  it("names each variable once and leaves no group empty", () => {
    const names = forkPaletteEntries.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
    for (const group of forkPalette) expect(group.entries.length).toBeGreaterThan(0);
  });
});

describe("the gate", () => {
  const fakeRoot = () => {
    const attributes = new Set<string>();
    return {
      attributes,
      toggleAttribute: (name: string, force?: boolean) => {
        if (force ?? !attributes.has(name)) attributes.add(name);
        else attributes.delete(name);
        return attributes.has(name);
      },
    };
  };

  it("follows forkPolicy.streamColors by default", () => {
    const root = fakeRoot();
    applyStreamColorsGate(root);
    expect(root.attributes.has(STREAM_COLORS_ATTRIBUTE)).toBe(forkPolicy.streamColors);
  });

  it("sets the attribute when on and removes it when off", () => {
    const root = fakeRoot();
    applyStreamColorsGate(root, true);
    expect([...root.attributes]).toEqual(["data-fork-colors"]);
    applyStreamColorsGate(root, false);
    expect([...root.attributes]).toEqual([]);
  });
});

// Colour rules in fork.css select these strings from upstream markup. If one is gone after an
// upstream merge, fix the matching fork.css rule (fork/FORK.md, "Stream colours") and then this list.
const expectations: Record<string, ReadonlyArray<string>> = {
  "appInit.tsx": ["applyStreamColorsGate(root);"],
  "components/chat/ThreadDetailsUsage.tsx": [
    'data-fork-usage-left={tone === "success" || undefined}',
    'data-fork-usage-fill={(tone !== "error" && tone !== "warning") || undefined}',
    "data-fork-usage-tick",
  ],
  "components/chat/MessagesTimeline.tsx": [
    "data-timeline-row-kind={row.kind}",
    // TurnFoldTimelineRow's outer element: fork.css redraws its line.
    '<div className="group/timeline-row border-b border-border/60 pb-2 pe-0.5 pt-1">',
  ],
  "components/chat/MessagesTimeline.logic.ts": ['kind: "turn-fold";'],
  // Work log (13Z-886): the fork's markers, and the running shine its label rules step around.
  "components/chat/WorkLog.tsx": [
    "data-fork-work-row>",
    "data-fork-work-icon",
    "data-fork-work-label",
  ],
  "components/chat/TimelineWorkEntryRow.tsx": [
    "data-fork-work-kind={forkWorkKind(entryIconName, workEntry.itemType)}",
    'data-fork-work-status={showFailedIndicator ? "failed" : undefined}',
    "data-fork-work-action",
    "data-fork-work-fail-mark",
    "data-fork-work-chevron",
  ],
  "components/chat/TimelineWorkGroupRows.tsx": [
    "data-fork-work-kind={forkKind}",
    'data-fork-work-kind={forkWorkKind("brain")}',
    "data-fork-work-kind={forkWorkKind(props.iconName)}",
    "data-fork-work-fail-mark",
    'active && "live-tool-shine relative"',
  ],
  "components/chat/TimelineRowParts.tsx": ['className="live-activity-focus pointer-events-none'],
  "components/chat/TimelinePendingApprovalRow.tsx": ['data-fork-box="request"'],
  "components/chat/V2LifecycleRow.tsx": ['data-fork-work-kind={forkWorkKind("t3-code")}'],
  "components/chat/V2ItemInspector.tsx": [
    "data-fork-exit-code={item.exitCode}",
    "data-fork-work-path",
    "data-fork-todo-status={forkTodoStatus(step.status)}",
    "<span data-fork-todo-glyph>{todoStepGlyph(step.status)}</span>",
  ],
  "components/chat/FileToolResult.tsx": ["data-fork-work-path"],
  "index.css": [
    "--color-border:",
    "--color-foreground:",
    "@utility live-tool-shine",
    "& > .live-activity-focus",
  ],
  "contextMenuFallback.ts": [
    'dataset.contextMenu = "true"',
    'button.setAttribute("role", "menuitem")',
    "text-destructive-foreground",
  ],
  "components/ui/menu.tsx": [
    'data-slot="menu-item"',
    'data-slot="menu-checkbox-item"',
    'data-slot="menu-radio-item"',
    'data-slot="menu-sub-trigger"',
    "data-variant={variant}",
  ],
};

describe("upstream markup the colour rules rely on", () => {
  it.each(Object.entries(expectations))("is still in %s", (file, strings) => {
    const source = read(file);
    for (const value of strings) expect(source, value).toContain(value);
  });
});

describe("work-log kinds", () => {
  it.each(FORK_WORK_KINDS)("%s sets the row colour from its own variable", (kind) => {
    const variable = `--fork-work-${kind}`;
    expect(forkPaletteEntries.map((entry) => entry.name)).toContain(variable);
    expect(colourSection()).toMatch(
      new RegExp(
        String.raw`:where\(\[data-fork-work-kind="${kind}"\]\)\s*\{\s*--fork-k: var\(${variable}\);`,
      ),
    );
  });
});

// The same list for the reply and box rules (13Z-885), kept apart so each issue's rows merge cleanly.
const repliesAndBoxesExpectations: Record<string, ReadonlyArray<string>> = {
  "components/chat/MessagesTimeline.tsx": [
    'data-message-role={row.kind === "message" ? row.message.role : undefined}',
    // TurnFoldTimelineRow's toggle: "Worked for …" text and chevron.
    "aria-expanded={row.expanded}",
  ],
  "components/chat/MessagesTimeline.logic.ts": ['kind: "proposed-plan";', 'kind: "sent-message";'],
  "index.css": [
    "--color-background: var(--background);",
    // --fork-reply-hr's dark default, and the scrollbar lane the composer fade leaves clear.
    "--contrast-muted-foreground:",
    "--app-scrollbar-width:",
    // The hover rules mix in the foreground that text-foreground paints with.
    "--color-foreground: var(--contrast-foreground);",
    "--color-code: var(--code-background);",
  ],
  "components/ChatMarkdown.tsx": ['"chat-markdown w-full min-w-0'],
  "components/chat/MarkdownCodeBlock.tsx": [
    'className="chat-markdown-codeblock ',
    '"chat-markdown-codeblock-header ',
    " bg-code ",
  ],
  "components/chat/MarkdownFileLink.tsx": [
    'const MARKDOWN_FILE_LINK_CLASS_NAME = "chat-markdown-file-link";',
  ],
  "components/ContextChip.tsx": ["text-(--context-chip-ink)", 'data-slot="context-chip-label"'],
  "components/chat/TimelineAssistantRows.tsx": [
    // The final answer's edge is drawn on the reply's text block.
    'data-thread-find-text="true"',
    "data-fork-reply-phase={forkReplyPhase(row.projectedItem, row.forkFoldPhase)}",
  ],
  "components/chat/TimelineUserMessageRow.tsx": [
    '<div className="group flex flex-col items-end gap-1" data-user-message-attribution="automation">',
    'data-user-message-attribution={folded ? "agent" : undefined}',
    'data-user-message-bubble=""',
    '"min-w-0 max-w-[80%] rounded-2xl bg-message text-message-foreground [--code-block-backdrop:var(--message-surface)]"',
    '"bg-message [--code-block-backdrop:var(--message-surface)]"',
    // FoldedMessageHeader: a button whose first child is the icon and second the label.
    '<Icon className="size-4 shrink-0 stroke-2 text-muted-foreground" />',
  ],
  "components/chat/V2LifecycleRow.tsx": ['"data-fork-box": "agent"', "data-fork-box-title"],
  "components/chat/SideThreadPane.tsx": ['data-fork-box={isSideChat ? undefined : "agent-pane"}'],
  "components/chat/ProposedPlanCard.tsx": [
    'data-fork-box="plan"',
    "data-fork-box-title",
    "from-card/95",
  ],
  "components/chat/SecretRequestCard.tsx": [
    'data-fork-box="request"',
    "data-fork-box-title",
    'data-fork-box-button="main"',
    'data-fork-box-button="second"',
  ],
  "components/chat/LinkRequestCard.tsx": [
    'data-fork-box="request"',
    "data-fork-box-title",
    'data-fork-box-button="main"',
    'data-fork-box-button="second"',
  ],
  "components/chat/FeedbackRequestCard.tsx": [
    'data-fork-box="request"',
    "data-fork-box-title",
    'data-fork-box-button="main"',
    'data-fork-box-button="second"',
  ],
  "components/chat/TimelineQuestionRow.tsx": [
    'data-fork-box="question"',
    "data-fork-box-icon",
    "data-fork-box-title",
    "data-fork-box-chevron",
    "data-fork-question-state",
    "data-fork-message-time",
  ],
  // Where you type: the composer overlay, the marker of its centred new-thread layout, its editor.
  "components/ChatView.tsx": ['data-chat-composer-overlay="true"', "data-draft-hero"],
  "components/ComposerPromptEditorTiptap.tsx": ['"composer-tiptap '],
};

describe("upstream markup the reply and box rules rely on", () => {
  it.each(Object.entries(repliesAndBoxesExpectations))("is still in %s", (file, strings) => {
    const source = read(file);
    for (const value of strings) expect(source, value).toContain(value);
  });
});

describe("forkReplyPhase", () => {
  const projected = (item: Record<string, unknown>) =>
    ({ item }) as unknown as Parameters<typeof forkReplyPhase>[0];

  it("reads the phase the provider gave an assistant message", () => {
    expect(forkReplyPhase(projected({ type: "assistant_message", phase: "commentary" }))).toBe(
      "commentary",
    );
    expect(forkReplyPhase(projected({ type: "assistant_message", phase: "final_answer" }))).toBe(
      "final_answer",
    );
  });

  it("gives nothing without a phase, for other items, or without an item", () => {
    expect(forkReplyPhase(projected({ type: "assistant_message" }))).toBeUndefined();
    expect(forkReplyPhase(projected({ type: "user_message" }))).toBeUndefined();
    expect(forkReplyPhase(undefined)).toBeUndefined();
  });

  it("falls back to the turn's fold, and the provider's phase wins over it", () => {
    expect(forkReplyPhase(projected({ type: "assistant_message" }), "commentary")).toBe(
      "commentary",
    );
    expect(forkReplyPhase(undefined, "final_answer")).toBe("final_answer");
    expect(
      forkReplyPhase(projected({ type: "assistant_message", phase: "final_answer" }), "commentary"),
    ).toBe("final_answer");
  });
});

describe("forkFoldPhases", () => {
  it("marks what a fold hides as notes and the rest of its turn as the answer", () => {
    const phases = forkFoldPhases([
      { hiddenEntryIds: new Set(["note", "work"]), entryIds: new Set(["note", "work", "answer"]) },
      { hiddenEntryIds: new Set(["note-2"]), entryIds: new Set(["note-2", "answer-2"]) },
    ]);
    expect(Object.fromEntries(phases)).toEqual({
      note: "commentary",
      work: "commentary",
      answer: "final_answer",
      "note-2": "commentary",
      "answer-2": "final_answer",
    });
    expect(phases.get("outside")).toBeUndefined();
  });
});
