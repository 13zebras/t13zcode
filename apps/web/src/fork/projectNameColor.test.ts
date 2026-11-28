import { describe, expect, it } from "vite-plus/test";

import { PROJECT_FAVICON_FALLBACK_MARKER } from "@t3tools/shared/projectFavicon";

import { deriveProjectIdentity } from "~/projectIdentity";
import { projectNameColor } from "./projectNameColor";

describe("project name colour", () => {
  it("takes a monogram's colour", () => {
    expect(
      projectNameColor(
        { title: "web", projectIcon: { kind: "monogram", text: "W", color: "teal" } },
        null,
      ),
    ).toBe("teal");
  });

  it("takes a chosen icon's colour", () => {
    expect(
      projectNameColor(
        { title: "web", projectIcon: { kind: "lucide", name: "rocket", color: "red" } },
        "https://example.test/favicon.png",
      ),
    ).toBe("red");
  });

  it("stays neutral for an emoji", () => {
    expect(
      projectNameColor({ title: "web", projectIcon: { kind: "emoji", emoji: "🚀" } }, null),
    ).toBe(null);
  });

  it("stays neutral for the project's own image", () => {
    expect(projectNameColor({ title: "web" }, "data:image/png;base64,AAAA")).toBe(null);
    expect(
      projectNameColor({ title: "web", projectIcon: null }, "https://example.test/a.svg"),
    ).toBe(null);
  });

  it("takes the automatic monogram's colour when there is no image", () => {
    const expected = deriveProjectIdentity("t13zcode").color;
    expect(projectNameColor({ title: "t13zcode" }, null)).toBe(expected);
    expect(projectNameColor({ title: "t13zcode" }, undefined)).toBe(expected);
    expect(
      projectNameColor(
        { title: "t13zcode" },
        `https://example.test/assets/${PROJECT_FAVICON_FALLBACK_MARKER}`,
      ),
    ).toBe(expected);
  });

  it("stays neutral when there is no title to make a monogram from", () => {
    expect(projectNameColor({ title: "   " }, null)).toBe(null);
  });
});
