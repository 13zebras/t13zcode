import type { ClientSettingsPatch } from "@t3tools/contracts";
import type { ReactNode } from "react";
import { FORK_MAX_FONT_SIZE, MIN_REGION_FONT_SIZE } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";

import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import type { REGION_FONT_SEARCH_IDS } from "./regionFontSettings";

type RegionSizeKey =
  | "fontSizeSidebarProjects"
  | "fontSizeSidebarThreads"
  | "fontSizeConversation"
  | "fontSizeWorkLog"
  | "fontSizeChrome";
type RegionFamilyKey =
  | "fontFamilySidebar"
  | "fontFamilyConversation"
  | "fontFamilyWorkLog"
  | "fontFamilyChrome";

const REGION_FONT_SIZES = Array.from(
  { length: FORK_MAX_FONT_SIZE - MIN_REGION_FONT_SIZE + 1 },
  (_, index) => MIN_REGION_FONT_SIZE + index,
);

/** The props of upstream's `FontFamilySettingsRow` these rows use. */
interface FontFamilyRowProps {
  id?: string;
  title: string;
  resetLabel: string;
  description: string;
  defaultFamily: string;
  defaultValue: string;
  value: string;
  onValueChange: (value: string) => void;
  onReset: () => void;
  size: {
    label: string;
    min: number;
    max: number;
    value: number;
    defaultValue: number;
    onChange: (value: number) => void;
  };
}

/**
 * `TypographySettings.tsx` passes in its row component and the Interface typeface, so this file
 * never imports it back.
 */
interface RegionRowsProps {
  Row: (props: FontFamilyRowProps) => ReactNode;
  interfaceFamily: string;
}

/** A region row with a typeface and a size. null in either means "Follow Interface". */
function RegionFontRow({
  Row,
  interfaceFamily,
  searchId,
  description,
  resetLabel,
  sizeLabel,
  sizeKey,
  familyKey,
}: RegionRowsProps & {
  searchId: (typeof REGION_FONT_SEARCH_IDS)[number];
  description: string;
  resetLabel: string;
  sizeLabel: string;
  sizeKey: RegionSizeKey;
  familyKey: RegionFamilyKey;
}) {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const size = settings[sizeKey];
  const family = settings[familyKey];
  const shownSize = size ?? settings.fontSizeInterface;
  const update = (
    patch: Partial<Record<RegionSizeKey | RegionFamilyKey, number | string | null>>,
  ) => updateSettings(patch as ClientSettingsPatch);
  return (
    <Row
      {...searchableSetting(searchId)}
      resetLabel={resetLabel}
      description={description}
      defaultFamily={interfaceFamily}
      defaultValue=""
      value={family ?? ""}
      onValueChange={(next) => update({ [familyKey]: next.trim() === "" ? null : next })}
      onReset={() => update({ [sizeKey]: null, [familyKey]: null })}
      size={{
        label: sizeLabel,
        min: MIN_REGION_FONT_SIZE,
        max: FORK_MAX_FONT_SIZE,
        value: shownSize,
        // The row offers its reset when the size differs from this, so a stored size always
        // does, even one equal to the Interface size.
        defaultValue: size === null ? shownSize : Number.NaN,
        onChange: (next) => update({ [sizeKey]: next }),
      }}
    />
  );
}

/** Sidebar threads share the projects row's typeface, so this row only has a size. */
function SidebarThreadsFontRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const size = settings.fontSizeSidebarThreads;
  const shownSize = size ?? settings.fontSizeInterface;
  return (
    <SettingsRow
      {...searchableSetting("sidebar-threads-font")}
      description={gt("Thread titles and their details line. Uses the sidebar projects typeface.")}
      resetAction={
        size === null ? null : (
          <SettingResetButton
            ariaLabel={gt("Reset sidebar threads font to follow the interface")}
            onClick={() => updateSettings({ fontSizeSidebarThreads: null })}
          />
        )
      }
      control={
        <Select
          value={String(shownSize)}
          onValueChange={(next) => {
            if (typeof next !== "string") return;
            const parsed = Number(next);
            if (REGION_FONT_SIZES.includes(parsed)) {
              updateSettings({ fontSizeSidebarThreads: parsed });
            }
          }}
        >
          <SelectTrigger
            size="sm"
            className="w-22 shrink-0"
            aria-label={gt("Sidebar threads font size")}
          >
            <SelectValue>{shownSize} px</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {REGION_FONT_SIZES.map((px) => (
              <SelectItem hideIndicator key={px} value={String(px)}>
                {px} px
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}

export function SidebarFontRows(props: RegionRowsProps) {
  const gt = useGT();
  return (
    <>
      <RegionFontRow
        {...props}
        searchId="sidebar-projects-font"
        description={gt(
          "Project and folder names in the sidebar. The typeface also applies to sidebar threads.",
        )}
        resetLabel={gt("Reset sidebar projects font to follow the interface")}
        sizeLabel={gt("Sidebar projects font size")}
        sizeKey="fontSizeSidebarProjects"
        familyKey="fontFamilySidebar"
      />
      <SidebarThreadsFontRow />
    </>
  );
}

export function ConversationFontRows(props: RegionRowsProps) {
  const gt = useGT();
  return (
    <>
      <RegionFontRow
        {...props}
        searchId="conversation-font"
        description={gt("Agent replies and your sent messages.")}
        resetLabel={gt("Reset conversation font to follow the interface")}
        sizeLabel={gt("Conversation font size")}
        sizeKey="fontSizeConversation"
        familyKey="fontFamilyConversation"
      />
      <RegionFontRow
        {...props}
        searchId="work-log-font"
        description={gt("Tool call rows, such as file reads and commands, and their details.")}
        resetLabel={gt("Reset work log font to follow the interface")}
        sizeLabel={gt("Work log font size")}
        sizeKey="fontSizeWorkLog"
        familyKey="fontFamilyWorkLog"
      />
    </>
  );
}

export function ChromeFontRow(props: RegionRowsProps) {
  const gt = useGT();
  return (
    <RegionFontRow
      {...props}
      searchId="chrome-font"
      description={gt("Menus, the command palette, and the top bar.")}
      resetLabel={gt("Reset menus and chrome font to follow the interface")}
      sizeLabel={gt("Menus and chrome font size")}
      sizeKey="fontSizeChrome"
      familyKey="fontFamilyChrome"
    />
  );
}
