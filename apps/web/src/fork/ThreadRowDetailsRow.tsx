import { T, useGT, useMessages, Var } from "gt-react";
import { ChevronDownIcon } from "lucide-react";

import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import { useSearchableSetting } from "~/components/settings/settingsSearch";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { getClientSettings, updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { useMultipleMachines, useThreadRowDetailsVisibility } from "./ThreadRowDetailsLine";
import {
  isDefaultThreadRowDetails,
  RESET_THREAD_ROW_DETAILS_ITEMS,
  setThreadRowDetailsItem,
  THREAD_ROW_DETAILS_ITEMS,
} from "./threadRowDetails";

/** Settings row with a tick box per item on a thread row's second line. */
export function ThreadRowDetailsRow() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const visibility = useThreadRowDetailsVisibility();
  const multipleMachines = useMultipleMachines();
  const isDefault = useClientSettings(isDefaultThreadRowDetails);
  const enabled = THREAD_ROW_DETAILS_ITEMS.filter((item) => visibility[item.id]).length;
  const reset = () => updateClientSettings(RESET_THREAD_ROW_DETAILS_ITEMS);
  return (
    <SettingsRow
      {...searchableSetting("thread-row-details")}
      devicePreference
      description={gt(
        "Choose what the second line of a sidebar thread shows. The machine name also shows by itself while more than one machine is connected.",
      )}
      resetAction={
        isDefault ? null : (
          <SettingResetButton
            ariaLabel={gt("Reset thread row details to default")}
            onClick={reset}
          />
        )
      }
      control={
        <Menu>
          <MenuTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-between sm:w-40"
                aria-label={gt("Thread row details: {enabled} of {total} on", {
                  enabled,
                  total: THREAD_ROW_DETAILS_ITEMS.length,
                })}
              />
            }
          >
            <T>
              <Var>{enabled}</Var> of <Var>{THREAD_ROW_DETAILS_ITEMS.length}</Var> on
            </T>
            <ChevronDownIcon aria-hidden />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuGroup>
              <MenuGroupLabel>
                <T>Show on the second line</T>
              </MenuGroupLabel>
              {THREAD_ROW_DETAILS_ITEMS.map((item) => (
                <MenuCheckboxItem
                  key={item.id}
                  checked={visibility[item.id]}
                  onCheckedChange={(checked) =>
                    updateClientSettings({
                      threadRowDetailsItems: setThreadRowDetailsItem(
                        getClientSettings(),
                        item,
                        checked,
                        multipleMachines,
                      ),
                    })
                  }
                >
                  {m(item.label)}
                </MenuCheckboxItem>
              ))}
            </MenuGroup>
            <MenuSeparator />
            <MenuItem disabled={isDefault} onClick={reset}>
              <T>Reset to default</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      }
    />
  );
}
