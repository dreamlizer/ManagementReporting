"use client";

import { useEffect, useState } from "react";
import {
  FontKey,
  ThemeKey,
  WORKBENCH_FONT_OPTIONS,
  WORKBENCH_THEME_OPTIONS,
  isWorkbenchFont,
  isWorkbenchTheme
} from "./workbench-appearance";

export type PreferenceOption<T extends string> = {
  value: T;
  label: string;
};

type UseWorkbenchPreferencesOptions<T extends string> = {
  defaultLocale: T;
  localeOptions: readonly T[];
  defaultTheme?: ThemeKey;
  defaultFont?: FontKey;
  localeStorageKey?: string;
};

type WorkbenchPreferencesSettingsProps<T extends string> = {
  open: boolean;
  onClose: () => void;
  locale: T;
  onLocaleChange: (value: T) => void;
  localeOptions: ReadonlyArray<PreferenceOption<T>>;
  localeLabel: string;
  theme: ThemeKey;
  font: FontKey;
  onThemeChange: (value: ThemeKey) => void;
  onFontChange: (value: FontKey) => void;
  title?: string;
  closeLabel?: string;
  themeLabel?: string;
  fontLabel?: string;
  themeOptions?: typeof WORKBENCH_THEME_OPTIONS;
  fontOptions?: typeof WORKBENCH_FONT_OPTIONS;
};

export function useWorkbenchPreferences<T extends string>({
  defaultLocale,
  localeOptions,
  defaultTheme = "consult",
  defaultFont = "sans",
  localeStorageKey = "st-report-locale"
}: UseWorkbenchPreferencesOptions<T>) {
  const [locale, setLocale] = useState<T>(defaultLocale);
  const [theme, setTheme] = useState<ThemeKey>(defaultTheme);
  const [font, setFont] = useState<FontKey>(defaultFont);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedLocale = window.localStorage.getItem(localeStorageKey);
    const savedTheme = window.localStorage.getItem("st-report-theme") as ThemeKey | null;
    const savedFont = window.localStorage.getItem("st-report-font") as FontKey | null;

    if (savedLocale && localeOptions.some((item) => item === savedLocale)) {
      setLocale(savedLocale as T);
    }
    if (isWorkbenchTheme(savedTheme)) {
      setTheme(savedTheme);
    }
    if (isWorkbenchFont(savedFont)) {
      setFont(savedFont);
    }
    setLoaded(true);
  }, [localeOptions, localeStorageKey]);

  useEffect(() => {
    if (typeof window === "undefined" || !loaded) return;
    window.localStorage.setItem(localeStorageKey, locale);
    window.localStorage.setItem("st-report-theme", theme);
    window.localStorage.setItem("st-report-font", font);
  }, [font, loaded, locale, localeStorageKey, theme]);

  return { locale, setLocale, theme, setTheme, font, setFont, appearanceReady: loaded };
}

export function WorkbenchPreferencesSettings<T extends string>({
  open,
  onClose,
  locale,
  onLocaleChange,
  localeOptions,
  localeLabel,
  theme,
  font,
  onThemeChange,
  onFontChange,
  title = "设置",
  closeLabel = "关闭",
  themeLabel = "配色方案",
  fontLabel = "字体",
  themeOptions = WORKBENCH_THEME_OPTIONS,
  fontOptions = WORKBENCH_FONT_OPTIONS
}: WorkbenchPreferencesSettingsProps<T>) {
  if (!open) return null;

  return (
    <div className="modalScrim settingsScrim" onClick={onClose}>
      <div className="settingsModal" onClick={(event) => event.stopPropagation()}>
        <div className="settingsHeader">
          <h3>{title}</h3>
          <button type="button" className="modalClose settingsClose" onClick={onClose}>
            {closeLabel}
          </button>
        </div>

        <div className="settingsSection">
          <div className="settingsLabel">{localeLabel}</div>
          <div className="settingsControls settingsControlsLang">
            {localeOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`settingsChoice settingsChoiceLang ${locale === option.value ? "selected" : ""}`}
                onClick={() => onLocaleChange(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="settingsSection">
          <div className="settingsLabel">{themeLabel}</div>
          <div className="settingsControls settingsControlsTheme">
            {themeOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`settingsChoice settingsChoiceTheme ${theme === option.key ? "selected" : ""}`}
                onClick={() => onThemeChange(option.key)}
              >
                <span className="themeDot" style={{ backgroundColor: option.dot }} />
                <span>{option.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="settingsSection">
          <div className="settingsLabel">{fontLabel}</div>
          <div className="settingsControls settingsControlsFont">
            {fontOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`settingsChoice settingsChoiceFont ${font === option.key ? "selected" : ""}`}
                onClick={() => onFontChange(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
