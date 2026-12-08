import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "./page-view.css";

/** A workspace page that preserves its underlying list and browser Back entry. */
export function PageView({ title, onClose, children, className = "" }: {
  title: string; onClose: () => void; children: ReactNode; className?: string;
}) {
  const close = useRef(onClose);
  close.current = onClose;
  const heading = useRef<HTMLHeadingElement>(null);
  const [host] = useState(() => document.querySelector<HTMLElement>(".app main"));
  useEffect(() => {
    const previous = window.location.href;
    const url = new URL(previous);
    const marker = crypto.randomUUID();
    const [path, query = ""] = url.hash.split("?");
    const params = new URLSearchParams(query);
    params.set("screen", title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, ""));
    url.hash = `${path}?${params}`;
    window.history.pushState({ ...window.history.state, workspacePage: marker }, "", url);
    const back = () => close.current();
    window.addEventListener("popstate", back);
    heading.current?.focus();
    heading.current?.scrollIntoView?.({ block: "start" });
    return () => {
      window.removeEventListener("popstate", back);
      if (window.history.state?.workspacePage === marker) window.history.replaceState(null, "", previous);
    };
  }, []);
  const page = <section className={`workspace-page-view ${className}`} aria-label={title}>
    <header className="workspace-page-heading">{host?.dataset.masterCompact !== "true" && <button type="button" className="btn secondary" onClick={() => close.current()}><ArrowLeft size={17} /> Back</button>}<div><span>WORKSPACE</span><h2 ref={heading} tabIndex={-1}>{title}</h2></div></header>
    <div className="workspace-page-content">{children}</div>
  </section>;
  return host ? createPortal(page, host) : page;
}
