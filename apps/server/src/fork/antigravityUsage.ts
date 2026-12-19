// Shorter names for the rows agy reports; any other row keeps upstream's label.
const FORK_LABELS: Record<string, string> = {
  Session: "Gemini 5 hour",
  Weekly: "Gemini weekly",
  "Claude and GPT session": "Claude/GPT 5 hour",
  "Claude and GPT weekly": "Claude/GPT weekly",
};

export const antigravityUsageLabel = (label: string) => FORK_LABELS[label] ?? label;
