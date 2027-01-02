// oxlint-disable effecttsgo/node-builtin-import -- a plain test that reads a few source files once.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

const sourceDirectory = NodePath.join(import.meta.dirname, "..");
const read = (file: string) => NodeFS.readFileSync(NodePath.join(sourceDirectory, file), "utf8");

// fork.css (region text sizes, placeholder, welcome heading) selects these strings from upstream
// markup. If one is gone after an upstream merge, fix the matching fork.css rule (fork/FORK.md, "Region
// fonts") and then this list.
const expectations: Record<string, ReadonlyArray<string>> = {
  "components/sidebar/SidebarThreadRow.tsx": [
    "data-thread-item=",
    '"sidebar-row-folder"',
    '"sidebar-row-slim"',
    'data-testid="sidebar-row-card"',
    "flex h-9 items-center",
    "flex h-6 min-w-0 items-center",
    "relative flex h-6 shrink-0 items-center justify-end",
    '"contents"',
    "h-(--sidebar-card-height)",
    '"h-10 items-start" : "h-5 items-center"',
    "group/sidebar-status-slot relative ml-auto flex h-5 shrink-0",
    "mt-0.5 h-4 truncate text-sidebar-foreground/75 text-xs leading-4",
    "[contain-intrinsic-size:auto_--spacing(9)]",
    "[contain-intrinsic-size:auto_--spacing(13.5)]",
    "[contain-intrinsic-size:auto_--spacing(18)]",
  ],
  "components/sidebar/SidebarDraftBlock.tsx": [
    'data-testid="sidebar-draft-row"',
    "relative z-10 h-(--sidebar-card-height) px-(--sidebar-row-content-inset)",
    "flex h-5 min-w-0 items-center gap-1.5",
    "ml-auto flex h-5 min-w-5",
  ],
  "components/sidebar/SidebarProjectFolderHeader.tsx": [
    'data-testid="sidebar-project-folder"',
    "flex h-8 w-full",
  ],
  "components/chat/MessagesTimeline.tsx": ["data-timeline-row-kind={row.kind}"],
  "components/chat/MessagesTimeline.logic.ts": [
    "message",
    "assistant-meta",
    "proposed-plan",
    "sent-message",
    "work",
    "work-live",
    "work-toggle",
    "thinking",
    "turn-fold",
    "working",
  ].map((kind) => `kind: "${kind}";`),
  "components/chat/TimelineWorkGroupRows.tsx": [
    // The "Working for…" line. With agents running it is min-h-6 and grows on its own.
    "flex min-w-0 gap-2 text-sm leading-relaxed",
    '"h-6 items-baseline px-1"',
  ],
  "contextMenuFallback.ts": [
    'dataset.contextMenu = "true"',
    '"menuitem"',
    "font-size:0.875rem;line-height:1.25rem",
    "font-size:0.75rem",
    "ps-4 text-muted-foreground text-xs",
  ],
  "index.css": [
    ":is(.chat-markdown, .composer-tiptap) h1",
    ".chat-markdown table {",
    ".chat-markdown section[data-footnotes] {",
    ".chat-markdown a[data-footnote-ref],",
    ".chat-markdown a[data-footnote-backref] {",
  ],
  "components/ui/menu.tsx": ['data-slot="menu-positioner"'],
  "components/ui/command.tsx": ['data-slot="command-dialog-popup"'],
  "components/ChatView.tsx": ["data-chat-header", "data-draft-hero"],
  // The welcome heading is resized through --text-2xl and --text-3xl inside [data-draft-hero].
  "components/chat/DraftHeroHeadline.tsx": [
    "font-normal text-2xl text-foreground tracking-tight sm:text-3xl",
  ],
  "components/chat/DraftHeroProjectHeading.tsx": [
    "whitespace-nowrap font-normal text-3xl tracking-tight",
    "font-normal text-2xl text-foreground tracking-tight sm:text-3xl",
    "lg:group-data-[inline=true]/draft-hero:text-3xl",
  ],
  "components/chat/TriageDraftHero.tsx": [
    "font-normal text-2xl text-foreground tracking-tight sm:text-3xl",
  ],
  "components/ComposerPromptEditorTiptap.tsx": ["data-composer-placeholder"],
  // Not markup: the hook that applies the region settings (regionFontVariables.test.ts tests it).
  "appInit.tsx": [
    "const applyRegionFonts = createRegionFontApplier(root);",
    "applyRegionFonts(settings, separateFonts);",
  ],
};

describe("region text sizes rely on upstream markup", () => {
  for (const [file, strings] of Object.entries(expectations)) {
    const source = read(file);
    it.each(strings)(`${file} still contains %s`, (expected) => {
      expect(source).toContain(expected);
    });
  }
});
