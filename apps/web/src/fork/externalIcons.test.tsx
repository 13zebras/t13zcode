import type { ToolActivityIcon } from "@t3tools/contracts/providerRuntime";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { MarkdownExternalLinkContent } from "../components/chat/MarkdownExternalLink";
import { ToolActivityIconView } from "../components/chat/TimelineToolActivityIcon";
import { TimelineRowCtx } from "../components/chat/timelineRowContext";
import { AcpRegistryAgentIcon } from "../components/settings/AcpRegistryIcon";
import { allowedAcpRegistryIconUrl } from "./externalIcons";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(await load(), "externalIcons"),
);

const imageSources = (html: string) =>
  Array.from(html.matchAll(/<img[^>]*src="([^"]*)"/g), (m) => m[1]);

function renderToolIcon(icon: ToolActivityIcon, resolvedTheme: "light" | "dark") {
  return renderToStaticMarkup(
    <TimelineRowCtx value={{ resolvedTheme, activeThreadEnvironmentId: null } as never}>
      <ToolActivityIconView icon={icon} fallbackName="browser" className="size-4" muted={false} />
    </TimelineRowCtx>,
  );
}

describe("external icons off", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows a chat link's bundled globe instead of asking Google for the site's icon", () => {
    const html = renderToStaticMarkup(
      <MarkdownExternalLinkContent host="example.com" plainText="https://example.com/page">
        https://example.com/page
      </MarkdownExternalLinkContent>,
    );
    expect(imageSources(html)).toEqual([]);
    expect(html).toContain("<svg");
  });

  it("shows a tool row's bundled icon instead of a site favicon or provider logo", () => {
    const icons: ReadonlyArray<ToolActivityIcon> = [
      { _tag: "website", pageUrl: "https://example.com/docs" },
      { _tag: "website", pageUrl: "https://github.com/pingdotgg/t3code" },
      {
        _tag: "website",
        pageUrl: "https://example.com/docs",
        faviconUrl: "https://example.com/icon.png",
      },
      {
        _tag: "themed-logo",
        logoUrl: "https://connectors.example.com/logo.png",
        logoUrlDark: "https://connectors.example.com/logo-dark.png",
      },
    ];
    for (const theme of ["light", "dark"] as const) {
      for (const icon of icons) {
        const html = renderToolIcon(icon, theme);
        expect(imageSources(html)).toEqual([]);
        expect(html).toContain("<svg");
      }
    }
  });

  it("keeps an inline logo, which loads without a request", () => {
    const inline = "data:image/png;base64,iVBORw0KGgo=";
    expect(imageSources(renderToolIcon({ _tag: "themed-logo", logoUrl: inline }, "dark"))).toEqual([
      inline,
    ]);
  });

  it("shows the bundled ACP icon without fetching the agent's icon from the registry", () => {
    const fetchIcon = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchIcon);
    const html = renderToStaticMarkup(
      <AcpRegistryAgentIcon icon="https://cdn.agentclientprotocol.com/registry/v1/latest/kilo.svg" />,
    );
    expect(fetchIcon).not.toHaveBeenCalled();
    expect(
      allowedAcpRegistryIconUrl("https://cdn.agentclientprotocol.com/registry/v1/latest/kilo.svg"),
    ).toBeNull();
    expect(imageSources(html)).toEqual([]);
    expect(html).toContain('data-slot="acp-icon-fallback"');
  });
});
