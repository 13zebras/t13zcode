import {
  DEFAULT_SERVER_SETTINGS,
  DEFAULT_T13Z_AUTO_ARCHIVE_SETTLED_DAYS,
  type ServerSettings,
} from "@t3tools/contracts/settings";
import { T, useGT } from "gt-react";
import { CircleHelpIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { Switch } from "../components/ui/switch";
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
import { derivedQuestionBoxColors } from "./timestampColors";

type T13zKey = Extract<
  keyof ServerSettings,
  | "t13zThreadTimestampPattern"
  | "t13zDetailsTimestampPattern"
  | "t13zTimestampColor"
  | "t13zStartedAtColor"
  | "t13zQuestionBoxColor"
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

function checkColor(
  color: string,
  invalid: string,
  preview?: (validColor: string) => ReactNode,
): Check {
  return typeof CSS !== "undefined" && CSS.supports("color", color) && color !== ""
    ? { ok: true, preview: preview ? preview(color) : null }
    : { ok: false, error: invalid };
}

function DerivedQuestionSwatches({ color }: { readonly color: string }) {
  const derived = derivedQuestionBoxColors(color);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span>
          <T>Accent:</T>
        </span>
        <span
          aria-hidden
          className="inline-block size-3.5 rounded-sm border border-border"
          style={{ backgroundColor: derived.accent }}
        />
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span>
          <T>Border:</T>
        </span>
        <span
          aria-hidden
          className="inline-block size-3.5 rounded-sm border border-border"
          style={{ backgroundColor: derived.border }}
        />
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span>
          <T>Background:</T>
        </span>
        <span
          aria-hidden
          className="inline-block size-3.5 rounded-sm border border-border"
          style={{ backgroundColor: derived.background }}
        />
      </span>
    </span>
  );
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

function parseAutoArchiveDays(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const days = Number(trimmed);
  if (!Number.isSafeInteger(days) || days < 1 || days > 3650) return null;
  return days;
}

function AutoArchiveSettledSection() {
  const gt = useGT();
  const saved = usePrimarySettings((settings) => settings.t13zAutoArchiveSettledAfterDays);
  const available = usePrimarySettingsAvailable();
  const updateSettings = useUpdatePrimarySettings();
  const [pendingEnable, setPendingEnable] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const enabled = saved !== null;
  const shown = enabled || pendingEnable;
  const raw =
    draft ?? (saved === null ? String(DEFAULT_T13Z_AUTO_ARCHIVE_SETTLED_DAYS) : String(saved));
  const parsed = parseAutoArchiveDays(raw);
  const canSave = parsed !== null && (pendingEnable || parsed !== saved);

  const saveDays = () => {
    if (parsed === null || (!pendingEnable && parsed === saved)) return;
    updateSettings(
      { t13zAutoArchiveSettledAfterDays: parsed },
      {
        onSaved: () => {
          setDraft(null);
          setPendingEnable(false);
        },
      },
    );
  };

  return (
    <SettingsSection title={gt`Threads`}>
      <SettingsRow
        title={gt`Auto-archive settled threads`}
        description={gt`Automatically archive settled threads after a number of days.`}
        resetAction={
          enabled ? (
            <SettingResetButton
              ariaLabel={gt`Reset auto-archive settled threads to default`}
              onClick={() => {
                setDraft(null);
                setPendingEnable(false);
                updateSettings({ t13zAutoArchiveSettledAfterDays: null });
              }}
            />
          ) : null
        }
        control={
          <Switch
            checked={shown}
            disabled={!available}
            onCheckedChange={(checked) => {
              if (checked) {
                setPendingEnable(true);
                setDraft(String(DEFAULT_T13Z_AUTO_ARCHIVE_SETTLED_DAYS));
              } else {
                setPendingEnable(false);
                setDraft(null);
                if (enabled) {
                  updateSettings({ t13zAutoArchiveSettledAfterDays: null });
                }
              }
            }}
            aria-label={gt`Auto-archive settled threads`}
          />
        }
      />
      {shown ? (
        <SettingsRow
          title={gt`Days after settling`}
          description={gt`Settled threads older than this are archived automatically.`}
          status={
            parsed === null ? (
              <span className="text-destructive-foreground">
                <T>Enter a whole number of days from 1 to 3650.</T>
              </span>
            ) : !enabled ? (
              <T>Click Save to enable automatic archiving.</T>
            ) : null
          }
          resetAction={
            enabled && saved !== DEFAULT_T13Z_AUTO_ARCHIVE_SETTLED_DAYS ? (
              <SettingResetButton
                ariaLabel={gt`Reset days after settling to default`}
                onClick={() => {
                  setDraft(null);
                  updateSettings({
                    t13zAutoArchiveSettledAfterDays: DEFAULT_T13Z_AUTO_ARCHIVE_SETTLED_DAYS,
                  });
                }}
              />
            ) : null
          }
          control={
            <form
              className="flex items-center gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                saveDays();
              }}
            >
              <Input
                aria-label={gt`Days after settling`}
                className="w-24"
                inputMode="numeric"
                value={raw}
                placeholder={String(DEFAULT_T13Z_AUTO_ARCHIVE_SETTLED_DAYS)}
                disabled={!available}
                onChange={(event) => setDraft(event.target.value)}
              />
              <span className="text-xs text-muted-foreground">
                <T>days</T>
              </span>
              <Button type="submit" size="sm" disabled={!available || !canSave}>
                <T>Save</T>
              </Button>
            </form>
          }
        />
      ) : null}
    </SettingsSection>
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
      <AutoArchiveSettledSection />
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
          description={gt`The time under replies, prompts, and questions. Hex or HSL.`}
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
      <SettingsSection title={gt`Conversation`}>
        <T13zTextSetting
          settingKey="t13zQuestionBoxColor"
          title={gt`Question box colour`}
          description={gt`Base colour for question boxes in the thread; border and background derive from it. Hex or HSL.`}
          check={(value) =>
            checkColor(value, badColor, (valid) => <DerivedQuestionSwatches color={valid} />)
          }
          adornment="swatch"
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
