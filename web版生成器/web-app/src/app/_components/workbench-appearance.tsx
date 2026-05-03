"use client";

import { useEffect, useState } from "react";

export type ThemeKey = "consult" | "mist" | "night" | "amber" | "berry";
export type FontKey = "sans" | "serif" | "song" | "kai";

type ThemeOption = {
  key: ThemeKey;
  dot: string;
  label: string;
};

type FontOption = {
  key: FontKey;
  label: string;
};

type WorkbenchAppearanceSettingsProps = {
  open: boolean;
  onClose: () => void;
  theme: ThemeKey;
  font: FontKey;
  onThemeChange: (value: ThemeKey) => void;
  onFontChange: (value: FontKey) => void;
  title?: string;
  closeLabel?: string;
  themeLabel?: string;
  fontLabel?: string;
};

export const WORKBENCH_THEME_OPTIONS: ThemeOption[] = [
  { key: "mist", dot: "var(--theme-swatch-mist)", label: "雾岭青" },
  { key: "night", dot: "var(--theme-swatch-night)", label: "夜幕黑" },
  { key: "consult", dot: "var(--theme-swatch-consult)", label: "咨询蓝" },
  { key: "amber", dot: "var(--theme-swatch-amber)", label: "秋金橙" },
  { key: "berry", dot: "var(--theme-swatch-berry)", label: "莓果粉" }
];

export const WORKBENCH_FONT_OPTIONS: FontOption[] = [
  { key: "sans", label: "微软雅黑" },
  { key: "serif", label: "等线" },
  { key: "song", label: "宋体" }
];

export function isWorkbenchTheme(value: string | null): value is ThemeKey {
  return WORKBENCH_THEME_OPTIONS.some((item) => item.key === value);
}

export function isWorkbenchFont(value: string | null): value is FontKey {
  return WORKBENCH_FONT_OPTIONS.some((item) => item.key === value);
}

export function useWorkbenchAppearance(defaultTheme: ThemeKey = "consult", defaultFont: FontKey = "sans") {
  const [theme, setTheme] = useState<ThemeKey>(defaultTheme);
  const [font, setFont] = useState<FontKey>(defaultFont);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedTheme = window.localStorage.getItem("st-report-theme") as ThemeKey | null;
    const savedFont = window.localStorage.getItem("st-report-font") as FontKey | null;

    if (isWorkbenchTheme(savedTheme)) {
      setTheme(savedTheme);
    }
    if (isWorkbenchFont(savedFont)) {
      setFont(savedFont);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !loaded) return;
    window.localStorage.setItem("st-report-theme", theme);
    window.localStorage.setItem("st-report-font", font);
  }, [font, loaded, theme]);

  return { theme, setTheme, font, setFont, appearanceReady: loaded };
}

export function WorkbenchAppearanceSettings({
  open,
  onClose,
  theme,
  font,
  onThemeChange,
  onFontChange,
  title = "设置",
  closeLabel = "关闭",
  themeLabel = "配色方案",
  fontLabel = "字体"
}: WorkbenchAppearanceSettingsProps) {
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
          <div className="settingsLabel">{themeLabel}</div>
          <div className="settingsControls settingsControlsTheme">
            {WORKBENCH_THEME_OPTIONS.map((option) => (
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
            {WORKBENCH_FONT_OPTIONS.map((option) => (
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
