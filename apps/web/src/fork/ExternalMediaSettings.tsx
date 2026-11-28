import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts";
import { useGT } from "gt-react";

import {
  SettingResetButton,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { useSearchableSetting } from "../components/settings/settingsSearch";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "../components/settings/useScopedSettings";
import { Switch } from "../components/ui/switch";

/** Settings > Chat: whether remote media in replies loads without a click. */
export function ExternalMediaSettingsSection() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const enabled = useScopedSettings((settings) => settings.loadExternalMediaAutomatically);
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsSection id="remote-media" title={gt("External media")}>
      <SettingsRow
        {...setting("external-media")}
        description={gt(
          "Show images, video and audio from other websites in replies and previews without a click. Those websites then learn your IP address and when you read the reply.",
        )}
        resetAction={
          enabled !== DEFAULT_UNIFIED_SETTINGS.loadExternalMediaAutomatically ? (
            <SettingResetButton
              ariaLabel={gt("Reset external media loading to default")}
              onClick={() =>
                updateSettings({
                  loadExternalMediaAutomatically:
                    DEFAULT_UNIFIED_SETTINGS.loadExternalMediaAutomatically,
                })
              }
            />
          ) : null
        }
        control={
          <Switch
            checked={enabled}
            onCheckedChange={(checked) =>
              updateSettings({ loadExternalMediaAutomatically: Boolean(checked) })
            }
            aria-label={gt("Load external media automatically")}
          />
        }
      />
    </SettingsSection>
  );
}
