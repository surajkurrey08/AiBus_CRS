import { type ReactNode } from "react";

export function Panel({
  title,
  aside,
  beforeHeading,
  children,
  className = "",
}: {
  title?: string;
  aside?: ReactNode;
  beforeHeading?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {beforeHeading}
      {title && (
        <div className="panel-heading">
          <h3>{title}</h3>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}
