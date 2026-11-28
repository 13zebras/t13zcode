import { describe, expect, it } from "vite-plus/test";

import { toolGroupSummaryIconName } from "../components/chat/TimelineWorkEntryRow.logic";
import { forkTodoStatus, forkWorkKind, forkWorkStatus } from "./workLogKind";

describe("forkWorkKind", () => {
  it.each([
    ["eye", "read"],
    ["square-pen", "edit"],
    ["terminal", "run"],
    ["search", "search"],
    ["globe", "web"],
    ["browser", "web"],
    ["bot", "agent"],
    ["brain", "thinking"],
    ["list-todo", "todo"],
    ["wrench", "tool"],
    ["hammer", "tool"],
    ["zap", "tool"],
    ["t3-code", "tool"],
    ["pull-request", "tool"],
  ] as const)("maps the %s icon to %s", (icon, kind) => {
    expect(forkWorkKind(icon)).toBe(kind);
  });

  it.each(["check", "circle-alert", "message-circle", "x"] as const)(
    "leaves the %s icon without a kind",
    (icon) => {
      expect(forkWorkKind(icon)).toBeUndefined();
    },
  );

  it("leaves rows without an icon, and system notices, without a kind", () => {
    expect(forkWorkKind(undefined)).toBeUndefined();
    expect(forkWorkKind("zap", "system_notice")).toBeUndefined();
    expect(forkWorkKind("terminal", "command_execution")).toBe("run");
  });

  it("gives grouped rows the kind of their summary icon", () => {
    expect(forkWorkKind(toolGroupSummaryIconName("command"))).toBe("run");
    expect(forkWorkKind(toolGroupSummaryIconName("read"))).toBe("read");
    expect(forkWorkKind(toolGroupSummaryIconName("edit"))).toBe("edit");
    expect(forkWorkKind(toolGroupSummaryIconName("code-search"))).toBe("search");
    expect(forkWorkKind(toolGroupSummaryIconName("search"))).toBe("web");
    expect(forkWorkKind(toolGroupSummaryIconName("agent-tool"))).toBe("agent");
    expect(forkWorkKind(toolGroupSummaryIconName("reasoning"))).toBe("thinking");
    expect(forkWorkKind(toolGroupSummaryIconName("dynamic-tool"))).toBe("tool");
  });
});

describe("forkWorkStatus", () => {
  it("prefers failed, then waiting, then running", () => {
    expect(forkWorkStatus("run", { failed: true, running: true, waiting: true })).toBe("failed");
    expect(forkWorkStatus("run", { running: true, waiting: true })).toBe("waiting");
    expect(forkWorkStatus("run", { running: true })).toBe("running");
    expect(forkWorkStatus("run", {})).toBeUndefined();
  });

  it("keeps a running thinking row in its own colour", () => {
    expect(forkWorkStatus("thinking", { running: true })).toBeUndefined();
    expect(forkWorkStatus(undefined, { running: true })).toBe("running");
  });
});

describe("forkTodoStatus", () => {
  it("maps completed to done, running to active and anything else to pending", () => {
    expect(forkTodoStatus("completed")).toBe("done");
    expect(forkTodoStatus("running")).toBe("active");
    expect(forkTodoStatus("pending")).toBe("pending");
    expect(forkTodoStatus("cancelled")).toBe("pending");
  });
});
