import { ReactNode } from "react";

type WorkbenchFrameProps = {
  safeTag?: string;
  title: ReactNode;
  description?: ReactNode;
  topLeading?: ReactNode;
  topActions?: ReactNode;
  children: ReactNode;
  theme?: string;
  font?: string;
  lang?: string;
  mainClassName?: string;
  headerClassName?: string;
  signature?: string;
};

export function WorkbenchFrame({
  safeTag,
  title,
  description,
  topLeading,
  topActions,
  children,
  theme = "amber",
  font = "serif",
  lang = "zh-CN",
  mainClassName = "",
  headerClassName = "",
  signature = "POWERED BY JIAZENG"
}: WorkbenchFrameProps) {
  const mainClasses = ["app", "appShell", `theme-${theme}`, `font-${font}`, mainClassName].filter(Boolean).join(" ");
  const headerClasses = ["topCard", headerClassName].filter(Boolean).join(" ");

  return (
    <main className={mainClasses} lang={lang}>
      <header className={headerClasses}>
        {topLeading || safeTag || topActions ? (
          <div className="topMeta">
            {topLeading ? (
              <div className="topLeading">{topLeading}</div>
            ) : safeTag ? (
              <div className="safeTag">{safeTag}</div>
            ) : (
              <div />
            )}
            {topActions ? <div className="topActions">{topActions}</div> : null}
          </div>
        ) : null}
        <h1>{title}</h1>
        {description ? <div className="frameDesc">{description}</div> : null}
        <div className="topSignature">{signature}</div>
      </header>
      {children}
    </main>
  );
}
