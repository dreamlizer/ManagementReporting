"use client";

type ArrowIconProps = {
  direction?: "left" | "right";
  double?: boolean;
  className?: string;
};

export function ArrowIcon({ direction = "right", double = false, className = "" }: ArrowIconProps) {
  const classes = ["arrowIcon", direction === "left" ? "isLeft" : "isRight", double ? "isDouble" : "", className].filter(Boolean).join(" ");

  return (
    <span className={classes} aria-hidden="true">
      {double ? (
        <svg viewBox="0 0 100 40" className="arrowIconTrail">
          <path d="M24 11H38V6L60 20L38 34V29H24V11Z" />
        </svg>
      ) : null}
      <svg viewBox="0 0 100 40" className="arrowIconMain">
        <path d="M40 11H54V5L88 20L54 35V29H40V11Z" />
      </svg>
    </span>
  );
}
