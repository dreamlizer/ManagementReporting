"use client";

import { useEffect, useId, useRef, useState } from "react";

type Option = {
  value: string;
  label: string;
};

type AnimatedSelectProps = {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  ariaLabel: string;
};

export function AnimatedSelect({ value, options, onChange, ariaLabel }: AnimatedSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const selected = options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    function handlePointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    window.addEventListener("mousedown", handlePointer);
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("mousedown", handlePointer);
      window.removeEventListener("keydown", handleEscape);
    };
  }, []);

  return (
    <div ref={rootRef} className={`animatedSelect ${open ? "open" : ""}`}>
      <button
        type="button"
        className="animatedSelectTrigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{selected?.label}</span>
        <i className="animatedSelectChevron" aria-hidden="true" />
      </button>

      <div className="animatedSelectPortal">
        <ul id={menuId} className="animatedSelectMenu" role="listbox" aria-label={ariaLabel}>
          {options.map((option) => (
            <li key={option.value} role="option" aria-selected={option.value === value}>
              <button
                type="button"
                className={`animatedSelectOption ${option.value === value ? "active" : ""}`}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                <span>{option.label}</span>
                {option.value === value ? <b>✓</b> : null}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
