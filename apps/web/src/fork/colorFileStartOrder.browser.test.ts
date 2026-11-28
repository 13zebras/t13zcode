import { expect, it } from "vite-plus/test";

import { applyThemeCss } from "../themeCss";
import { applyForkColorCss } from "./colorFile";

// Its own file, so no other test has created the theme's sheet first: at start the cached colour
// file is adopted before any theme CSS arrives.
it("keeps winning when the theme's custom CSS arrives after it, as at start", () => {
  const probe = document.createElement("div");
  probe.dataset.forkColorProbe = "";
  document.body.append(probe);
  using _probe = { [Symbol.dispose]: () => probe.remove() };
  using _theme = { [Symbol.dispose]: () => applyThemeCss(undefined) };
  using _colors = { [Symbol.dispose]: () => applyForkColorCss("") };

  applyForkColorCss("[data-fork-color-probe] { color: rgb(2, 2, 2); }");
  applyThemeCss("[data-fork-color-probe] { color: rgb(1, 1, 1); }");
  expect(getComputedStyle(probe).color).toBe("rgb(2, 2, 2)");
});
