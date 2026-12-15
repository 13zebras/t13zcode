import { createFileRoute } from "@tanstack/react-router";
import { forkPolicy } from "@t3tools/shared/fork/policy";

import { UsagePage as ForkUsagePage } from "../fork/usage/UsagePage";
import { UsagePage } from "../components/usage/UsagePage";

export const Route = createFileRoute("/_chat/usage")({
  component: forkPolicy.usageLimitPools ? UsagePage : ForkUsagePage,
});
