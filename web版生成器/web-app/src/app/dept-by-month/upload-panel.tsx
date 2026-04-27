"use client";

import { DragEvent } from "react";
import { AnimatedSelect } from "../_components/animated-select";
import { STAGE_TWO_MONTHLY_ACCEPT } from "../_lib/file-rules";
import { DropZoneKey, QuarterMonth, ResultState } from "./types";

type SelectOption = {
  value: string;
  label: string;
};

type Props = {
  year: string;
  currentMonth: QuarterMonth;
  completeCount: number;
  uploadedFiles: Array<{ month: QuarterMonth; file: File }>;
  dragging: DropZoneKey | null;
  statusType: ResultState["type"];
  yearOptions: SelectOption[];
  monthOptions: SelectOption[];
  monthLabel: (month: QuarterMonth) => string;
  middleEllipsis: (text: string, maxLength?: number) => string;
  onYearChange: (value: string) => void;
  onMonthChange: (value: string) => void;
  onDragChange: (value: DropZoneKey | null) => void;
  onDrop: (event: DragEvent<HTMLLabelElement>) => void;
  onFilesSelect: (files: FileList) => void;
  onRemoveMonthFile: (month: QuarterMonth) => void;
  onClearAllFiles: () => void;
  onHistoryClick: () => void;
};

export function StageTwoUploadPanel({
  year,
  currentMonth,
  completeCount,
  uploadedFiles,
  dragging,
  statusType,
  yearOptions,
  monthOptions,
  monthLabel,
  middleEllipsis,
  onYearChange,
  onMonthChange,
  onDragChange,
  onDrop,
  onFilesSelect,
  onRemoveMonthFile,
  onClearAllFiles,
  onHistoryClick
}: Props) {
  return (
    <section className="leftPane">
      <div className="panel">
        <div className="panelHead">
          <h2>上传各月部门决算文件</h2>
        </div>

        <section className="processRangeCard processRangeCardCompact">
          <div className="processRangeSelectors">
            <div className="processRangeField">
              <span>年份</span>
              <AnimatedSelect value={year} options={yearOptions} onChange={onYearChange} ariaLabel="第二阶段年份" />
            </div>
            <div className="processRangeField">
              <span>报表月份</span>
              <AnimatedSelect
                value={String(currentMonth)}
                options={monthOptions}
                onChange={onMonthChange}
                ariaLabel="第二阶段累计月份"
              />
            </div>
          </div>
        </section>

        <div className="currentUploadCard bulkUploadCard">
          <div className="currentUploadHead bulkUploadHead compactUploadHead">
            <div className="counter uploadReadyCounter">
              {completeCount}/{currentMonth} <span>文件已就绪</span>
            </div>
          </div>

          <label
            className={`dropZone currentDropZone bulkDropZone ${dragging === "bulk" ? "active" : ""} ${uploadedFiles.length > 0 ? "ready" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              onDragChange("bulk");
            }}
            onDragLeave={() => onDragChange(null)}
            onDrop={onDrop}
          >
            <input
              type="file"
              accept={STAGE_TWO_MONTHLY_ACCEPT}
              multiple
              onChange={(event) => {
                if (event.target.files?.length) onFilesSelect(event.target.files);
                event.currentTarget.value = "";
              }}
            />
            <span className="dropHint">
              一次拖入或选择多个月份的部门决算。系统会按文件名识别月份，只接收不晚于当前报表月份的文件。
            </span>
            <span className="pickBtn">批量选择文件</span>
          </label>
        </div>

        <section className="uploadLedgerCard">
          <div className="uploadLedgerHead">
            <div>
              <strong>已上传月份</strong>
            </div>
            {uploadedFiles.length > 0 ? (
              <button type="button" className="uploadLedgerClearBtn" onClick={onClearAllFiles}>
                清空
              </button>
            ) : null}
          </div>

          {uploadedFiles.length > 0 ? (
            <div className="uploadLedgerGrid">
              {uploadedFiles.map(({ month, file }) => (
                <article key={month} className="uploadLedgerItem" title={file.name}>
                  <span className="historyChipTag uploadLedgerMonth">{String(month).padStart(2, "0")}月</span>
                  <strong className="uploadLedgerName">{middleEllipsis(file.name, 28)}</strong>
                  <button
                    type="button"
                    className="uploadLedgerClose"
                    aria-label={`移除${monthLabel(month)}文件`}
                    onClick={() => onRemoveMonthFile(month)}
                  >
                    ×
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <div className="processHintCard uploadLedgerHint">
              <strong>还没有上传文件</strong>
              <p>上传后会按月份自动排序显示在这里。</p>
            </div>
          )}
        </section>

        <div className="runRow runRowSplit">
          <button type="submit" className="runLaunchBtn" disabled={statusType === "loading"}>
            <span>{statusType === "loading" ? "正在解析..." : "开始解析"}</span>
          </button>
          <button type="button" className="runHistoryBtn" onClick={onHistoryClick} disabled={statusType === "loading"}>
            历史记录
          </button>
        </div>
      </div>
    </section>
  );
}
