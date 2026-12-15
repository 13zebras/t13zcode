import { expect, it } from "vite-plus/test";

import { leftColumnCount } from "./UsageLimitColumns";

it.each([
  { name: "keeps everything left while it fits", heights: [200, 200], page: 424, left: 2 },
  { name: "moves what does not fit right", heights: [200, 200, 200], page: 600, left: 2 },
  { name: "keeps an item taller than the page left", heights: [900, 200], page: 600, left: 1 },
  { name: "evens out two overfull columns", heights: Array(8).fill(200), page: 450, left: 4 },
  { name: "leaves a tall last item right", heights: [100, 1000], page: 500, left: 1 },
])("$name", ({ heights, page, left }) => {
  expect(leftColumnCount(heights, page)).toBe(left);
});
