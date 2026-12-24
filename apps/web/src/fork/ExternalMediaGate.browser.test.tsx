import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act, render } from "../../test/render";
import "../index.css";

import iconPath from "../../../../assets/fork/t13z-web-favicon-16x16.png?url";
import { HostImageUrlContext } from "../components/chat/hostImageUrl";

// Atoms derived from the server config run in the real registry over a missing config.
vi.mock(import("../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const noConfig = Atom.make(null);
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      configValueAtom: (() => noConfig) as never,
    },
  };
});
vi.mock(import("../state/session"), async (original) => {
  const { AuthStandardClientScopes } = await import("@t3tools/contracts/auth");
  const granted = new Set<string>(AuthStandardClientScopes);
  const hasScope = (environmentId: unknown, scope: string) =>
    environmentId !== null && granted.has(scope);
  return {
    ...(await original()),
    useEnvironmentScope: hasScope as never,
    readEnvironmentScope: hasScope as never,
  };
});
vi.mock(import("../remoteOpen"), async (original) => ({
  ...(await original()),
  useRemoteOpenResolution: () => ({ state: { mode: "local-exec" }, isResolved: true }) as never,
}));

// A small store, so a test can switch the setting while the reply stays mounted.
const settings = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let automatic = false;
  return {
    update: vi.fn(),
    automatic: () => automatic,
    set(value: boolean) {
      automatic = value;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});
vi.mock(import("../hooks/useSettings"), async (original) => {
  const actual = await original();
  const { useSyncExternalStore } = await import("react");
  type Settings = ReturnType<typeof actual.getClientSettings>;
  function useClientSettings<T = Settings>(select?: (settings: Settings) => T): T {
    const automatic = useSyncExternalStore(settings.subscribe, settings.automatic);
    const merged = { ...actual.getClientSettings(), loadExternalMediaAutomatically: automatic };
    return select ? select(merged) : (merged as T);
  }
  return { ...actual, useClientSettings, updateClientSettings: settings.update as never };
});

const theme = vi.hoisted(() => ({ current: "light" as "light" | "dark" }));
vi.mock(import("../hooks/useTheme"), async (original) => ({
  ...(await original()),
  useRenderedAppearance: () => theme.current,
}));

const openViewer = vi.hoisted(() => vi.fn());
vi.mock(import("../components/chat/ExpandedImagePreview"), async (original) => ({
  ...(await original()),
  resolveMarkdownMediaPreview: ((...args: unknown[]) => {
    openViewer(...args);
    return new Promise(() => {});
  }) as never,
}));

import ChatMarkdown from "../components/ChatMarkdown";

// An absolute http(s) URL, so the renderer treats it as another host's image; the test server serves it.
const remoteImage = new URL(iconPath, window.location.origin).href;
const pixel =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function setup(loadExternalMediaAutomatically = false) {
  settings.set(loadExternalMediaAutomatically);
  settings.update.mockReset();
  openViewer.mockReset();
  theme.current = "light";
}

const requestsFor = (url: string) => performance.getEntriesByName(url, "resource").length;

it("shows a placeholder and requests nothing until the image is asked for", async () => {
  setup();
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={`Before ![shot](${remoteImage}) after`} />,
  );
  const placeholder = screen.getByRole("group", { name: /^Image from .+ · shot$/ });
  await expect.element(placeholder).toBeVisible();
  expect(screen.container.querySelector("img")).toBeNull();
  expect(requestsFor(remoteImage)).toBe(0);

  await userEvent.click(screen.getByRole("button", { name: "Load image" }));
  const image = screen.container.querySelector("img");
  expect(image?.getAttribute("src")).toBe(remoteImage);
  expect(image?.getAttribute("referrerpolicy")).toBe("no-referrer");
  expect(image?.hasAttribute("srcset")).toBe(false);
  await vi.waitFor(() => expect(image?.naturalWidth).toBeGreaterThan(0));
  expect(settings.update).not.toHaveBeenCalled();
});

it("loads from the keyboard and keeps focus where the placeholder was", async () => {
  setup();
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={`![shot](${remoteImage})`} />,
  );
  const load = screen.getByRole("button", { name: "Load image" });
  await expect.element(load).toBeVisible();
  (load.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(screen.container.querySelector("img")).not.toBeNull());
  expect(screen.container.contains(document.activeElement)).toBe(true);
  expect(document.activeElement?.contains(screen.container.querySelector("img"))).toBe(true);
});

it("turns the setting on from the placeholder's shortcut", async () => {
  setup();
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={`![shot](${remoteImage})`} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Always load external media" }));
  expect(settings.update).toHaveBeenCalledWith({ loadExternalMediaAutomatically: true });
  await vi.waitFor(() =>
    expect(screen.container.querySelector("img")?.getAttribute("src")).toBe(remoteImage),
  );
});

it("loads a remote image at once while the setting is on", async () => {
  setup(true);
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={`Before ![shot](${remoteImage}) after`} />,
  );
  await vi.waitFor(() =>
    expect(screen.container.querySelector("img")?.getAttribute("src")).toBe(remoteImage),
  );
  expect(screen.container.querySelector('[role="group"]')).toBeNull();
  expect(screen.container.textContent).not.toContain("Load image");
});

it("renders inline and host images as before", async () => {
  setup();
  const hostImageUrl = vi.fn((_path: string) => pixel);
  await using screen = await render(
    <HostImageUrlContext value={hostImageUrl}>
      <ChatMarkdown
        cwd={undefined}
        text={`Inline ![dot](${pixel}) and local ![shot](</work/shot.png>)`}
      />
    </HostImageUrlContext>,
  );
  await vi.waitFor(() =>
    expect(
      [...screen.container.querySelectorAll("img")].map((image) => image.getAttribute("alt")),
    ).toEqual(["shot"]),
  );
  expect(hostImageUrl).toHaveBeenCalledWith("/work/shot.png");
  // The chat sanitizer drops `data:` image sources, so upstream shows this one as unavailable.
  expect(screen.container.textContent).toContain("Image unavailable · dot");
  expect(screen.container.querySelector('[role="group"]')).toBeNull();
  expect(screen.container.textContent).not.toContain("Load image");
});

it.each(["Load image", "label"])(
  "a click on the placeholder's %s inside a link neither follows it nor opens the viewer",
  async (target) => {
    setup();
    await using screen = await render(
      <ChatMarkdown cwd={undefined} text={`[![shot](${remoteImage})](${remoteImage})`} />,
    );
    const placeholder = screen.getByRole("group", { name: /^Image from .+ · shot$/ });
    await expect.element(placeholder).toBeVisible();
    const clicks: MouseEvent[] = [];
    const record = (event: MouseEvent) => clicks.push(event);
    window.addEventListener("click", record, true);
    try {
      await userEvent.click(
        target === "label"
          ? placeholder.getByText(/^Image from .+ · shot$/)
          : screen.getByRole("button", { name: "Load image" }),
      );
    } finally {
      window.removeEventListener("click", record, true);
    }
    expect(clicks).toHaveLength(1);
    expect(clicks[0]?.defaultPrevented).toBe(true);
    expect(openViewer).not.toHaveBeenCalled();
    expect(Boolean(screen.container.querySelector("img"))).toBe(target !== "label");
  },
);

it("holds back a protocol-relative source", async () => {
  setup();
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text="![cdn](//cdn.example/a.png)" />,
  );
  await expect
    .element(screen.getByRole("group", { name: "Image from cdn.example · cdn" }))
    .toBeVisible();
  expect(screen.container.querySelector("img")).toBeNull();
});

it("holds back a picture's remote dark source in the dark appearance", async () => {
  setup();
  theme.current = "dark";
  await using screen = await render(
    <ChatMarkdown
      cwd={undefined}
      text={
        '<picture><source media="(prefers-color-scheme: dark)" srcset="https://dark.example/logo.png">' +
        '<img src="https://light.example/logo.png" alt="logo"></picture>'
      }
    />,
  );
  await expect
    .element(screen.getByRole("group", { name: "Image from dark.example · logo" }))
    .toBeVisible();
  expect(screen.container.querySelector("img")).toBeNull();
});

it.each([
  ["video", "clip.mp4", "Video", "Load video"],
  ["audio", "song.mp3", "Audio", "Load audio"],
])("holds back remote %s", async (element, file, noun, load) => {
  setup();
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={`![take](https://media.example/${file})`} />,
  );
  await expect
    .element(screen.getByRole("group", { name: `${noun} from media.example · take` }))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: load })).toBeVisible();
  expect(screen.container.querySelector(element)).toBeNull();
});

it("holds back again what was not clicked when the setting is switched off", async () => {
  setup();
  await using screen = await render(
    <ChatMarkdown cwd={undefined} text={`![one](${remoteImage}) ![two](${remoteImage}?two)`} />,
  );
  const alts = () =>
    [...screen.container.querySelectorAll("img")].map((image) => image.getAttribute("alt"));
  await userEvent.click(
    screen.getByRole("group", { name: /· one$/ }).getByRole("button", { name: "Load image" }),
  );
  expect(alts()).toEqual(["one"]);

  await act(() => settings.set(true));
  await vi.waitFor(() => expect(alts()).toEqual(["one", "two"]));

  await act(() => settings.set(false));
  await vi.waitFor(() => expect(alts()).toEqual(["one"]));
  await expect.element(screen.getByRole("group", { name: /· two$/ })).toBeVisible();
});
