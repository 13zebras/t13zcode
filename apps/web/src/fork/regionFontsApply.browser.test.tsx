import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { RunId, TurnItemId, type OrchestrationV2TurnItem } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { createMemoryHistory } from "@tanstack/react-router";
import type * as Context from "effect/Context";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/index.css";
// The thread and draft routes load ChatView lazily; its first transform would eat the timeout.
import "~/components/ChatView";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
  type FakeThread,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";
import { RESET_REGION_FONTS } from "./regionFontSettings";
import { applyRegionFontVariables, type RegionFontSettings } from "./regionFontVariables";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

/** One turn: a question, a command the agent ran, and its markdown answer. */
function threadWithCommand(): FakeThread {
  const thread = threadWithHistory("fonts", 1);
  const [question, answer] = thread.items;
  if (!question || !answer) throw new Error("threadWithHistory returned no items");
  const command = {
    id: TurnItemId.make("fonts-command"),
    threadId: thread.id,
    runId: RunId.make("fonts-run-0"),
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    status: "completed",
    title: null,
    startedAt: answer.startedAt,
    completedAt: answer.completedAt,
    updatedAt: answer.updatedAt,
    type: "command_execution",
    input: "vp run check:changed",
    output: "All checks pass.",
    exitCode: 0,
  } satisfies OrchestrationV2TurnItem;
  return { ...thread, items: [question, command, { ...answer, ordinal: 2 }] };
}

const SIZE_CLASS = /^text-(3xs|2xs|xs|sm|base|lg|xl|2xl)$/;

/** The first visible element in `container` that sets its size with a Tailwind text step. */
function sizedText(container: Element | null, label: string): HTMLElement {
  if (container) {
    for (const element of container.querySelectorAll<HTMLElement>("*")) {
      if (![...element.classList].some((name) => SIZE_CLASS.test(name))) continue;
      if (!element.textContent?.trim() || element.getClientRects().length === 0) continue;
      return element;
    }
  }
  throw new Error(`No sized text found in the ${label} region`);
}

const containing = (selector: string, text: string) =>
  [...document.querySelectorAll(selector)].find((element) => element.textContent?.includes(text)) ??
  null;

// One element per region, looked up again each time because rows can re-render.
const regions = {
  sidebarProjects: () =>
    sizedText(containing('[data-testid="sidebar-project-folder"]', "render"), "sidebar projects"),
  sidebarThreads: () =>
    sizedText(containing("[data-thread-item]", "Thread fonts"), "sidebar threads"),
  conversation: () =>
    sizedText(containing('[data-timeline-row-kind="message"]', "Answer 0"), "conversation"),
  workLog: () =>
    sizedText(
      document.querySelector(
        '[data-timeline-row-kind="work"], [data-timeline-row-kind="work-toggle"], [data-timeline-row-kind="turn-fold"]',
      ),
      "work log",
    ),
  chrome: () => sizedText(document.querySelector("[data-chat-header]"), "menus and chrome"),
};
type Region = keyof typeof regions;

const sizeSetting: Record<Region, keyof RegionFontSettings> = {
  sidebarProjects: "fontSizeSidebarProjects",
  sidebarThreads: "fontSizeSidebarThreads",
  conversation: "fontSizeConversation",
  workLog: "fontSizeWorkLog",
  chrome: "fontSizeChrome",
};

const fontSize = (element: HTMLElement) => Number.parseFloat(getComputedStyle(element).fontSize);
const measure = () =>
  Object.fromEntries(
    Object.entries(regions).map(([region, find]) => [region, fontSize(find())]),
  ) as Record<Region, number>;

const root = () => document.documentElement;
const rootFontSize = () => Number.parseFloat(getComputedStyle(root()).fontSize);

function applyRegions(settings: Partial<RegionFontSettings>) {
  applyRegionFontVariables(root(), { ...RESET_REGION_FONTS, ...settings }, true);
}

const followInterfaceAfterTest = () => ({
  [Symbol.dispose]: () => applyRegions({}),
});

async function renderAt(path: string) {
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  // AppRoot brings its own router.
  return render(<AppRoot router={router} />, { router: false });
}

describe("region fonts in the app", () => {
  it("resizes each region on its own and Follow Interface restores today's sizes", async () => {
    await page.viewport(1400, 900);
    const thread = threadWithCommand();
    using _environment = installFakeEnvironment([thread]);
    using _fonts = followInterfaceAfterTest();
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    await using _app = await renderAt(`/${ENVIRONMENT_ID}/${thread.id}`);

    // The first app render can take longer than the default second when files run together.
    await vi.waitFor(() => measure(), { timeout: 10_000 });
    const before = measure();
    const scale = 24 / rootFontSize();

    for (const region of Object.keys(regions) as Region[]) {
      applyRegions({ [sizeSetting[region]]: 24 });
      const after = measure();
      for (const other of Object.keys(regions) as Region[]) {
        const expected = other === region ? before[other] * scale : before[other];
        expect(after[other], `${other} with ${region} at 24px`).toBeCloseTo(expected, 1);
      }
      applyRegions({});
      expect(measure(), `every region after ${region} follows the Interface again`).toEqual(before);
    }

    // A typeface reaches its region only.
    const otherFamily = getComputedStyle(regions.workLog()).fontFamily;
    applyRegions({ fontFamilyConversation: "Georgia" });
    expect(getComputedStyle(regions.conversation()).fontFamily).toMatch(/^Georgia,/);
    expect(getComputedStyle(regions.workLog()).fontFamily).toBe(otherFamily);
  });

  it("shows the message box placeholder at half opacity and a smaller welcome heading", async () => {
    await page.viewport(1400, 900);
    using _environment = installFakeEnvironment([]);
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const draftId = DraftId.make("draft-region-fonts");
    useComposerDraftStore
      .getState()
      .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId);
    await using _app = await renderAt(`/draft/${draftId}`);

    const placeholder = await vi.waitFor(
      () => {
        const element = document.querySelector<HTMLElement>("[data-composer-placeholder]");
        if (!element) throw new Error("The composer placeholder did not render.");
        return element;
      },
      { timeout: 10_000 },
    );
    expect(getComputedStyle(placeholder).opacity).toBe("0.5");
    const editor = document.querySelector<HTMLElement>(".composer-tiptap");
    expect(editor && getComputedStyle(editor).opacity).toBe("1");

    const heading = await vi.waitFor(() => {
      const element = document.querySelector<HTMLElement>("[data-draft-hero] h1");
      if (!element) throw new Error("The welcome heading did not render.");
      return element;
    });
    expect(fontSize(heading)).toBeCloseTo(rootFontSize() + 6, 1);
  });
});
