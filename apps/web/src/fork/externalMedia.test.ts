import { classifyMarkdownImageSource } from "@t3tools/shared/markdownLinks";
import { describe, expect, it } from "vite-plus/test";

import { externalMediaHost, isExternalMediaSource } from "./externalMedia";

const isExternal = (src: string) =>
  isExternalMediaSource(classifyMarkdownImageSource(src, "/work/project"));

describe("isExternalMediaSource", () => {
  it.each([
    "https://example.com/a.png",
    "http://example.com/a.png",
    "HTTPS://Example.com/a.png",
    "//cdn.example.com/a.png",
    "<https://example.com/a b.png>",
    "https://example.com/clip.mp4",
    "https://example.com/clip.mp3",
  ])("waits for a click before loading %s", (src) => {
    expect(isExternal(src)).toBe(true);
  });

  it.each([
    "data:image/png;base64,iVBORw0KGgo=",
    "DATA:image/svg+xml,%3Csvg%3E",
    "blob:https://app.example/6b2c1d3e",
    "/work/project/shot.png",
    "./shot.png",
    "assets/shot.png",
    "file:///work/project/shot.png",
    "C:\\work\\shot.png",
    "t3-context:abc",
    "#fragment",
  ])("loads %s as before", (src) => {
    expect(isExternal(src)).toBe(false);
  });
});

describe("externalMediaHost", () => {
  it.each([
    ["https://Example.com:8443/a.png", "example.com:8443"],
    ["//cdn.example.com/a.png", "cdn.example.com"],
    ["https://bücher.example/a.png", "xn--bcher-kva.example"],
    ["https:evil.com/a.png", "evil.com"],
    ["https:/evil.com/a.png", "evil.com"],
  ])("names the host of %s", (uri, host) => {
    expect(externalMediaHost(uri, "http://localhost:3773/chat")).toBe(host);
  });

  it("names the page's own host when the browser would read the source as a path", () => {
    expect(externalMediaHost("https:evil.com/a.png", "https://app.example/chat")).toBe(
      "app.example",
    );
  });
});
