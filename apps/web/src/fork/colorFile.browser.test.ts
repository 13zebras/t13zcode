import { expect, it } from "vite-plus/test";

import { applyThemeCss } from "../themeCss";
import {
  applyCachedForkColorCss,
  applyForkColorCss,
  COLOR_FILE_CACHE_KEY,
  receiveForkColorCss,
} from "./colorFile";

it("wins over the theme's custom CSS at equal specificity and keeps winning after it changes", () => {
  const probe = document.createElement("div");
  probe.dataset.forkColorProbe = "";
  document.body.append(probe);
  using _probe = { [Symbol.dispose]: () => probe.remove() };
  using _theme = { [Symbol.dispose]: () => applyThemeCss(undefined) };
  using _colors = { [Symbol.dispose]: () => applyForkColorCss("") };
  const style = getComputedStyle(probe);

  applyThemeCss("[data-fork-color-probe] { color: rgb(1, 1, 1); }");
  applyForkColorCss(
    "[data-fork-color-probe] { color: rgb(2, 2, 2); background-image: url(https://example.com/a.png); }",
  );
  expect(style.color).toBe("rgb(2, 2, 2)");
  expect(style.backgroundImage).toBe("none");

  applyThemeCss("[data-fork-color-probe] { color: rgb(3, 3, 3); }");
  expect(style.color).toBe("rgb(2, 2, 2)");

  applyForkColorCss("");
  expect(style.color).toBe("rgb(3, 3, 3)");
});

it("caches what the server sends, clears it on empty content, and applies it at start", () => {
  const probe = document.createElement("div");
  probe.dataset.forkColorProbe = "";
  document.body.append(probe);
  using _probe = { [Symbol.dispose]: () => probe.remove() };
  using _colors = { [Symbol.dispose]: () => receiveForkColorCss("") };
  const style = getComputedStyle(probe);
  const css = "[data-fork-color-probe] { color: rgb(4, 4, 4); }";

  receiveForkColorCss(css);
  expect(localStorage.getItem(COLOR_FILE_CACHE_KEY)).toBe(css);

  applyForkColorCss("");
  expect(style.color).not.toBe("rgb(4, 4, 4)");
  applyCachedForkColorCss();
  expect(style.color).toBe("rgb(4, 4, 4)");

  receiveForkColorCss("");
  expect(localStorage.getItem(COLOR_FILE_CACHE_KEY)).toBeNull();
  expect(style.color).not.toBe("rgb(4, 4, 4)");
});
