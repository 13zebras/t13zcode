import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { type AssetResource, EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ExternalMediaAllowedContext } from "../../fork/ExternalMediaGate";
import { PullRequestMarkdown, PullRequestMarkdownContext } from "./PullRequestMarkdown";

const requested = vi.hoisted(() => [] as Array<AssetResource | null>);
vi.mock(import("~/assets/assetUrls"), async (original) => ({
  ...(await original()),
  useAssetUrlState: (_environmentId, resource) => {
    requested.push(resource);
    return { _tag: "Loading" };
  },
}));

function setup() {
  requested.length = 0;
}

async function renderBody(
  host: string,
  options: {
    lineBreaks?: boolean;
    repository?: string;
    text?: string;
    allowExternalMedia?: boolean;
  } = {},
) {
  const {
    repository = null,
    text = "first line\nsecond line",
    allowExternalMedia = true,
    ...props
  } = options;
  const context = {
    extensions: {},
    lineBreaks: sourceControlClients.get(host).hardLineBreaks ?? false,
    threadRef: null,
    repository,
  };
  // The fork holds remote media back until the user allows it; most tests cover what loads then.
  return render(
    <ExternalMediaAllowedContext value={allowExternalMedia}>
      <PullRequestMarkdownContext value={context}>
        <PullRequestMarkdown
          text={text}
          cwd="/repo"
          environmentId={EnvironmentId.make("local")}
          {...props}
        />
      </PullRequestMarkdownContext>
    </ExternalMediaAllowedContext>,
  );
}

it.each(["github", "forgejo", "azure-devops"])("%s breaks a single newline", async (host) => {
  await using screen = await renderBody(host);
  await expect.element(screen.getByText(/first line/)).toBeInTheDocument();
  expect(screen.container.querySelectorAll("p br")).toHaveLength(1);
});

it.each(["gitlab", "bitbucket", "gitcafe", "unknown"])(
  "%s joins a single newline",
  async (host) => {
    await using screen = await renderBody(host);
    await expect.element(screen.getByText(/first line/)).toBeInTheDocument();
    expect(screen.container.querySelectorAll("p br")).toHaveLength(0);
  },
);

it("lets text the host did not write opt out of the host's breaks", async () => {
  await using screen = await renderBody("github", { lineBreaks: false });
  await expect.element(screen.getByText(/first line/)).toBeInTheDocument();
  expect(screen.container.querySelectorAll("p br")).toHaveLength(0);
});

it("loads the body's host media in the pull request's repository, not the checkout's", async () => {
  setup();
  const image = "https://github.com/user-attachments/assets/7195f963-51a9-4331-be74-3e06be760422";
  const video = "https://github.com/user-attachments/assets/2f8c1a90-1b2c-4d5e-8f90-abcdef123456";
  await using _screen = await renderBody("github", {
    repository: "enterprise/private",
    text: `![shot](${image})\n\n${video}`,
  });
  await vi.waitFor(() =>
    expect(requested).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          cwd: "/repo",
          url: expect.stringContaining("7195f963"),
          repository: "enterprise/private",
        }),
        expect.objectContaining({
          cwd: "/repo",
          url: expect.stringContaining("2f8c1a90"),
          repository: "enterprise/private",
        }),
      ]),
    ),
  );
});

it("holds back the body's videos and host attachments until each is asked for", async () => {
  setup();
  const video = "https://videos.example/demo.mp4";
  const attachment =
    "https://github.com/user-attachments/assets/2f8c1a90-1b2c-4d5e-8f90-abcdef123456";
  await using screen = await renderBody("github", {
    allowExternalMedia: false,
    text: `${video}\n\n<video src="https://videos.example/tagged.mp4"></video>\n\n${attachment}`,
  });
  const videos = screen.getByRole("group", { name: "Video from videos.example" });
  // The first render can take longer than the default second when many files run together.
  await vi.waitFor(() => expect(videos.all()).toHaveLength(2), { timeout: 10_000 });
  await expect.element(screen.getByRole("group", { name: "Image from github.com" })).toBeVisible();
  expect(screen.container.querySelector("video")).toBeNull();
  expect(requested).toEqual([]);

  await userEvent.click(videos.first().getByRole("button", { name: "Load video" }));
  await vi.waitFor(() =>
    expect(screen.container.querySelector("video")?.getAttribute("src")).toBe(video),
  );
  expect(requested).toEqual([]);

  await userEvent.click(screen.getByRole("button", { name: "Load image" }));
  await vi.waitFor(() =>
    expect(requested).toContainEqual(expect.objectContaining({ url: attachment })),
  );
});
