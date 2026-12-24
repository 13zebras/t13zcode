import { DEFAULT_SERVER_SETTINGS, type ServerSettings } from "@t3tools/contracts/settings";
import { T, useGT } from "gt-react";
import { CircleHelpIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import {
  usePrimarySettings,
  usePrimarySettingsAvailable,
  useUpdatePrimarySettings,
} from "../hooks/useSettings";
import { DATE_PATTERN_SYMBOLS, formatDatePattern, parseDatePattern } from "./datePattern";

type T13zKey = Extract<
  keyof ServerSettings,
  | "t13zThreadTimestampPattern"
  | "t13zDetailsTimestampPattern"
  | "t13zTimestampColor"
  | "t13zStartedAtColor"
>;

type Check =
  | { readonly ok: true; readonly preview: ReactNode }
  | { readonly ok: false; readonly error: string };

function PatternKey() {
  const gt = useGT();
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button type="button" variant="ghost" size="icon-sm" aria-label={gt`Pattern symbols`} />
        }
      >
        <CircleHelpIcon />
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="end" className="w-64">
        <p className="mb-2 text-xs text-muted-foreground">
          <T>For 3 February 2026 at 21:05:07. Any other character is copied as typed.</T>
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 font-mono text-xs">
          {DATE_PATTERN_SYMBOLS.map(([symbol, example]) => (
            <div key={symbol} className="contents">
              <dt>{symbol}</dt>
              <dd className="text-muted-foreground">{example}</dd>
            </div>
          ))}
        </dl>
      </PopoverPopup>
    </Popover>
  );
}

/** A text setting saved with its Save button, checked as it is typed. */
function T13zTextSetting({
  settingKey,
  title,
  description,
  check,
  adornment,
}: {
  readonly settingKey: T13zKey;
  readonly title: string;
  readonly description: string;
  readonly check: (value: string) => Check;
  readonly adornment: "patternKey" | "swatch";
}) {
  const gt = useGT();
  const saved = usePrimarySettings((settings) => settings[settingKey]);
  const available = usePrimarySettingsAvailable();
  const updateSettings = useUpdatePrimarySettings();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? saved;
  const result = check(value.trim());
  const defaultValue = DEFAULT_SERVER_SETTINGS[settingKey];
  const save = () => {
    if (!result.ok) return;
    updateSettings({ [settingKey]: value.trim() }, { onSaved: () => setDraft(null) });
  };

  return (
    <SettingsRow
      title={title}
      description={description}
      status={
        result.ok ? (
          result.preview
        ) : (
          <span className="text-destructive-foreground">{result.error}</span>
        )
      }
      resetAction={
        saved !== defaultValue ? (
          <SettingResetButton
            ariaLabel={gt`Reset ${{ title }} to default`}
            onClick={() => {
              setDraft(null);
              updateSettings({ [settingKey]: defaultValue });
            }}
          />
        ) : null
      }
      control={
        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          {adornment === "patternKey" ? <PatternKey /> : <Swatch color={value.trim()} />}
          <Input
            aria-label={title}
            className="w-56"
            autoCapitalize="none"
            spellCheck={false}
            value={value}
            placeholder={defaultValue}
            disabled={!available}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            disabled={!available || !result.ok || value.trim() === saved}
          >
            <T>Save</T>
          </Button>
        </form>
      }
    />
  );
}

const PREVIEW_DATE = new Date(2026, 11, 21, 22, 20, 30);

function checkPattern(
  pattern: string,
  errors: {
    readonly empty: string;
    readonly quote: string;
    readonly letter: (letter: string) => string;
  },
): Check {
  const parsed = parseDatePattern(pattern);
  if ("error" in parsed) {
    return {
      ok: false,
      error: parsed.error === "unclosedQuote" ? errors.quote : errors.letter(parsed.letter),
    };
  }
  if (pattern === "") return { ok: false, error: errors.empty };
  return {
    ok: true,
    preview: <span className="font-mono">{formatDatePattern(parsed, PREVIEW_DATE)}</span>,
  };
}

function checkColor(color: string, invalid: string): Check {
  return typeof CSS !== "undefined" && CSS.supports("color", color) && color !== ""
    ? { ok: true, preview: null }
    : { ok: false, error: invalid };
}

function Swatch({ color }: { readonly color: string }) {
  const valid = typeof CSS !== "undefined" && CSS.supports("color", color);
  return (
    <span
      aria-hidden
      className="size-6 shrink-0 rounded-md border border-border"
      style={valid ? { backgroundColor: color } : undefined}
    />
  );
}

/** The owner's own settings (fork/FORK.md, "t13z settings"), changed while the app runs. */
export function T13zSettings() {
  const gt = useGT();
  const patternErrors = {
    empty: gt`Enter a pattern.`,
    quote: gt`A quote is not closed.`,
    letter: (letter: string) =>
      gt`"${{ letter }}" is not a symbol. Put words in quotes, such as 'at'.`,
  };
  const badColor = gt`Enter a colour, such as #e0123a or hsl(350 100% 40%).`;
  return (
    <SettingsPageContainer>
      <SettingsSection title={gt`Timestamps`}>
        <T13zTextSetting
          settingKey="t13zThreadTimestampPattern"
          title={gt`Thread timestamps`}
          description={gt`The time under replies and prompts, and "Started at".`}
          check={(value) => checkPattern(value, patternErrors)}
          adornment="patternKey"
        />
        <T13zTextSetting
          settingKey="t13zDetailsTimestampPattern"
          title={gt`Thread details timestamps`}
          description={gt`Thread start, Last prompt and Running since, in the Thread details panel.`}
          check={(value) => checkPattern(value, patternErrors)}
          adornment="patternKey"
        />
        <T13zTextSetting
          settingKey="t13zTimestampColor"
          title={gt`Timestamp colour`}
          description={gt`The time under replies and prompts. Hex or HSL.`}
          check={(value) => checkColor(value, badColor)}
          adornment="swatch"
        />
        <T13zTextSetting
          settingKey="t13zStartedAtColor"
          title={gt`"Started at" colour`}
          description={gt`"Started at" beside the time under a reply. Hex or HSL.`}
          check={(value) => checkColor(value, badColor)}
          adornment="swatch"
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
