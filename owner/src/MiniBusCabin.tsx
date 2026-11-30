import type { ReactNode } from "react";

/** Compact mini-bus chassis frame with headlights, windshield, mirrors, and tail lights. */
export function MiniBusCabin({
  columns,
  children,
}: {
  columns: number;
  children: ReactNode;
}) {
  return (
    <div
      className="owner-minibus-cabin"
      role="group"
      aria-label="Mini bus seat layout"
      style={{ width: `min(100%, ${Math.max(228, columns * 62 + 44)}px)` }}
    >
      <div className="owner-minibus-nose" aria-hidden="true" />
      <div className="owner-minibus-windshield">Front of mini bus</div>
      <div
        className="owner-minibus-seat-grid"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {children}
      </div>
      <div className="owner-minibus-rear" aria-hidden="true" />
    </div>
  );
}
