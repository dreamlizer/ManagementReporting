"use client";

type HomeIconProps = {
  className?: string;
};

export function HomeIcon({ className = "" }: HomeIconProps) {
  const classes = ["homeIcon", className].filter(Boolean).join(" ");

  return (
    <span className={classes} aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M4.5 10.7 12 4.6l7.5 6.1" />
        <path d="M6.4 9.6v9.1h4.1v-5.2h3v5.2h4.1V9.6" />
      </svg>
    </span>
  );
}
