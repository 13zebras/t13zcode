import { mSource } from "gt-react";
import { describe, expect, it } from "vite-plus/test";

import {
  toolGroupSummaryIconName,
  workEntryIconName,
} from "../components/chat/TimelineWorkEntryRow.logic";
import type { TimelineWorkEntry } from "../components/chat/timelineRowContext";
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

  it("keeps only subagent and command notifications in a kind", () => {
    expect(forkWorkKind("bot", "notification")).toBe("agent");
    expect(forkWorkKind("terminal", "notification")).toBe("run");
    expect(forkWorkKind("eye", "notification")).toBeUndefined();
    expect(forkWorkKind("zap", "notification")).toBeUndefined();
    expect(forkWorkKind("t3-code", "notification")).toBeUndefined();
  });

  it("tells a file read from a command when both are command_execution rows", () => {
    const base = {
      createdAt: "2026-01-01T00:00:00Z",
      tone: "tool",
      itemType: "command_execution",
    } as const;
    // The file-read request kind is what makes a command_execution row a read (presentation.ts).
    const read = {
      ...base,
      id: "read",
      label: "Read file",
      requestKind: "file-read",
      detail: "apps/web/src/index.css",
    } as TimelineWorkEntry;
    const run = {
      ...base,
      id: "run",
      label: "Ran command",
      command: "vp run typecheck",
    } as TimelineWorkEntry;
    expect(workEntryIconName(read, mSource)).toBe("eye");
    expect(workEntryIconName(run, mSource)).toBe("terminal");
    expect(forkWorkKind(workEntryIconName(read, mSource), read.itemType)).toBe("read");
    expect(forkWorkKind(workEntryIconName(run, mSource), run.itemType)).toBe("run");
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
