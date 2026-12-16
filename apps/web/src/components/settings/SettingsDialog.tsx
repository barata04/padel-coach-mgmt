import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { type Language, type Theme, useSettings } from "@/stores/settings";

export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const settings = useSettings();
  const id = useId();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("settings.title")}</DialogTitle>
        <DialogDescription>{t("settings.description")}</DialogDescription>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-lang`}>{t("settings.language")}</Label>
          <NativeSelect
            id={`${id}-lang`}
            value={settings.language}
            onChange={(e) => settings.set({ language: e.target.value as Language })}
          >
            <option value="pt">Português</option>
            <option value="en">English</option>
          </NativeSelect>
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-theme`}>{t("settings.theme")}</Label>
          <NativeSelect
            id={`${id}-theme`}
            value={settings.theme}
            onChange={(e) => settings.set({ theme: e.target.value as Theme })}
          >
            <option value="light">{t("settings.themes.light")}</option>
            <option value="dark">{t("settings.themes.dark")}</option>
            <option value="auto">{t("settings.themes.auto")}</option>
          </NativeSelect>
        </div>
        <Toggle
          label={t("settings.sound")}
          checked={settings.sound}
          onChange={(sound) => settings.set({ sound })}
        />
        <Toggle
          label={t("settings.vibration")}
          checked={settings.vibration}
          onChange={(vibration) => settings.set({ vibration })}
        />
      </DialogContent>
    </Dialog>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-base">
      <input
        type="checkbox"
        className="size-6 accent-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}
