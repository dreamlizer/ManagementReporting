"use client";

import { CSSProperties, ReactNode, useEffect, useState } from "react";

type WorkbenchFrameProps = {
  safeTag?: string;
  title: ReactNode;
  description?: ReactNode;
  topLeading?: ReactNode;
  topActions?: ReactNode;
  titleActions?: ReactNode;
  children: ReactNode;
  theme?: string;
  font?: string;
  lang?: string;
  mainClassName?: string;
  headerClassName?: string;
  signature?: string;
  appearanceReady?: boolean;
};

const WORKBENCH_CANVAS_WIDTH = 1540;
const HOME_MIN_CANVAS_WIDTH = 1280;
const MIN_WORKBENCH_SCALE = 0.8;

function useWorkbenchMetrics(fluidHomeWidth: boolean) {
  const [metrics, setMetrics] = useState({ scale: 1, canvasWidth: WORKBENCH_CANVAS_WIDTH });

  useEffect(() => {
    function updateMetrics() {
      const availableWidth = Math.max(0, window.innerWidth - 36);
      const canvasWidth = fluidHomeWidth
        ? Math.max(HOME_MIN_CANVAS_WIDTH, Math.min(WORKBENCH_CANVAS_WIDTH, availableWidth))
        : WORKBENCH_CANVAS_WIDTH;
      const scale = Math.max(MIN_WORKBENCH_SCALE, Math.min(1, availableWidth / canvasWidth));
      setMetrics({
        scale: Number(scale.toFixed(4)),
        canvasWidth
      });
    }

    updateMetrics();
    window.addEventListener("resize", updateMetrics);
    return () => window.removeEventListener("resize", updateMetrics);
  }, [fluidHomeWidth]);

  return metrics;
}

export function WorkbenchFrame({
  safeTag,
  title,
  description,
  topLeading,
  topActions,
  titleActions,
  children,
  theme = "amber",
  font = "serif",
  lang = "zh-CN",
  mainClassName = "",
  headerClassName = "",
  signature = "POWERED BY JIAZENG",
  appearanceReady = true
}: WorkbenchFrameProps) {
  const isHomeFrame = mainClassName.split(/\s+/).includes("workbenchHome");
  const { scale, canvasWidth } = useWorkbenchMetrics(isHomeFrame);
  const mainClasses = ["app", "appShell", `theme-${theme}`, `font-${font}`, !appearanceReady ? "appearancePending" : "", mainClassName]
    .filter(Boolean)
    .join(" ");
  const headerClasses = ["topCard", headerClassName].filter(Boolean).join(" ");
  const style = {
    "--workbench-scale": scale,
    "--workbench-canvas-width": `${canvasWidth}px`
  } as CSSProperties;

  return (
    <main className={mainClasses} lang={lang} style={style}>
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
        {titleActions ? <div className="titleActions">{titleActions}</div> : null}
        {description ? <div className="frameDesc">{description}</div> : null}
        <div className="topSignature">{signature}</div>
      </header>
      {children}
    </main>
  );
}
