import { createFileRoute } from "@tanstack/react-router";

import { T13zSettings } from "../fork/T13zSettings";

export const Route = createFileRoute("/_chat/settings/t13z")({ component: T13zSettings });
