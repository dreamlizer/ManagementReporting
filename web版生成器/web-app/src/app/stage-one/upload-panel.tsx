"use client";

import { DragEvent, MutableRefObject } from "react";
import { STAGE_ONE_SOURCE_ACCEPT } from "../_lib/file-rules";
import { middleEllipsis } from "../_lib/text";
import { FileKey, ResultState, StageOneFileSlot, StageOneText } from "./types";

type Props = {
  text: StageOneText;
  submitLabel: string;
  loadingLabel: string;
  completeCount: number;
  year: string;
  month: string;
  yearOptions: string[];
  monthOptions: string[];
  fileSlots: StageOneFileSlot[];
  files: Record<FileKey, string>;
  dragging: FileKey | null;
  statusType: ResultState["type"];
  inputRefs: MutableRefObject<Record<FileKey, HTMLInputElement | null>>;
  onYearChange: (value: string) => void;
  onMonthChange: (value: string) => void;
  onDragChange: (value: FileKey | null) => void;
  onDrop: (key: FileKey, event: DragEvent<HTMLLabelElement>) => void;
  onFileSelect: (key: FileKey, file: File) => void;
  onClearFile: (key: FileKey) => void;
  onHistoryClick: () => void;
};

export function StageOneUploadPanel({
  text,
  submitLabel,
  loadingLabel,
  completeCount,
  year,
  month,
  yearOptions,
  monthOptions,
  fileSlots,
  files,
  dragging,
  statusType,
  inputRefs,
  onYearChange,
  onMonthChange,
  onDragChange,
  onDrop,
  onFileSelect,
  onClearFile,
  onHistoryClick
}: Props) {
  const isEnglish = text.pick === "Choose File";
  const selectedLabel = isEnglish ? "Selected" : "已选择文件";
  const readyLabel = isEnglish ? "File ready" : "已放入文件";
  const replaceHint = isEnglish ? "Drop another file here or choose one to replace it." : "再次拖入或选择文件以替换当前文件";
  const replaceButton = isEnglish ? "Replace File" : "更换文件";

  return (
    <section className="leftPane">
      <div className="panel">
        <div className="panelHead">
          <h2>{text.leftTitle}</h2>
          <div className="counter">
            {completeCount}/3 <span>{text.filesReady}</span>
          </div>
        </div>

        <div className="ymRow">
          <h3>{text.ymTitle}</h3>
          <div className="ymInline">
            <label>
              <span>{text.year}</span>
              <select name="year" value={year} onChange={(event) => onYearChange(event.target.value)} required>
                {yearOptions.map((optionYear) => (
                  <option key={optionYear} value={optionYear}>
                    {optionYear}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{text.month}</span>
              <select name="month" value={month} onChange={(event) => onMonthChange(event.target.value)} required>
                {monthOptions.map((optionMonth) => (
                  <option key={optionMonth} value={optionMonth}>
                    {optionMonth}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="dropList">
          {fileSlots.map((slot) => {
            const fileName = files[slot.key];
            return (
              <div key={slot.key} className="dropItem stageOneDropItem">
                <div className="dropHead">
                  <div className="dropTitle" title={slot.label}>
                    {slot.label}
                  </div>
                  <div className={`fileTag ${fileName ? "ready" : ""}`} title={fileName || text.notSelected}>
                    {fileName ? selectedLabel : text.notSelected}
                  </div>
                </div>
                <label
                  className={`dropZone ${dragging === slot.key ? "active" : ""} ${fileName ? "ready hasFile" : ""}`}
                  onDragOver={(event) => {
                    event.preventDefault();
                    onDragChange(slot.key);
                  }}
                  onDragLeave={() => onDragChange(null)}
                  onDrop={(event) => onDrop(slot.key, event)}
                >
                  <input
                    ref={(node) => {
                      inputRefs.current[slot.key] = node;
                    }}
                    name={slot.key}
                    type="file"
                    accept={STAGE_ONE_SOURCE_ACCEPT}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) onFileSelect(slot.key, file);
                    }}
                  />
                  {fileName ? (
                    <>
                      <button
                        type="button"
                        className="dropClearBtn"
                        aria-label={`${slot.label} ${isEnglish ? "clear" : "清除"}`}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          onClearFile(slot.key);
                        }}
                      >
                        {isEnglish ? "Clear" : "清除"}
                      </button>
                      <span className="dropReadyMark">{readyLabel}</span>
                      <strong className="dropFileName" title={fileName}>
                        {middleEllipsis(fileName, 42)}
                      </strong>
                      <span className="dropReplaceHint">{replaceHint}</span>
                      <span className="pickBtn pickBtnCompact">{replaceButton}</span>
                    </>
                  ) : (
                    <>
                      <span className="dropHint">{text.dropHint}</span>
                      <span className="pickBtn">{text.pick}</span>
                    </>
                  )}
                </label>
              </div>
            );
          })}
        </div>

        <div className="runRow runRowSplit">
          <button type="submit" className="runLaunchBtn" disabled={statusType === "loading"}>
            <span>{statusType === "loading" ? loadingLabel : submitLabel}</span>
          </button>
          <button type="button" className="runHistoryBtn" onClick={onHistoryClick} disabled={statusType === "loading"}>
            历史记录
          </button>
        </div>
      </div>
    </section>
  );
}
