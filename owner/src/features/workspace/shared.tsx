import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, downloadOwnerBlob } from "../../api";
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
export const rupees = (paise = 0) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);
export function useWorkspaceData(path: string) {
  const [data, setData] = useState<any>(); const [error, setError] = useState(""); const [loading, setLoading] = useState(true); const [version, setVersion] = useState(0);
  useEffect(() => { const controller = new AbortController(); setLoading(true); setError(""); setData(undefined); void api<any>(`/owner/workspace/${path}`, { signal: controller.signal }).then(r => { if (!controller.signal.aborted) setData(r.data); }).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); }); return () => controller.abort(); }, [path, version]);
  return { data, error, loading, reload: () => setVersion(v => v + 1) };
}
export function useWorkspaceAction() {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const lock = useRef(false);
  async function run(work: () => Promise<unknown>, success = "") { if (lock.current) return false; lock.current = true; setBusy(true); setError(""); setNotice(""); try { await work(); setNotice(success); return true; } catch (e) { setError((e as Error).message); return false; } finally { lock.current = false; setBusy(false); } }
  return { busy, error, notice, run };
}
export function Notices({ error, notice }: { error?: string; notice?: string }) { return <>{error && <p role="alert" className="op-alert error">{error}</p>}{notice && <p role="status" className="op-alert success">{notice}</p>}</>; }
export function DownloadButtons({ path, filename, onError }: { path: string; filename: string; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  return <div className="ow-actions">{["pdf", "xlsx", "csv"].map(format => <button key={format} className="op-btn" disabled={busy} onClick={async () => { setBusy(true); try { await downloadOwnerBlob(`/owner/workspace/${path}${path.includes("?") ? "&" : "?"}format=${format}`, `${filename}.${format}`); } catch (e) { onError((e as Error).message); } finally { setBusy(false); } }}>{format.toUpperCase()}</button>)}</div>;
}
export function WorkspaceDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null); const close = useRef(onClose); close.current = onClose;
  useEffect(() => { const prior = document.activeElement as HTMLElement; ref.current?.focus(); const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close.current(); } if (e.key === "Tab") { const all = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]') || [])]; if (!all.length) { e.preventDefault(); return; } const first = all[0], last = all[all.length - 1]; if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && (document.activeElement === last || document.activeElement === ref.current)) { e.preventDefault(); first.focus(); } } }; document.addEventListener("keydown", key); return () => { document.removeEventListener("keydown", key); prior?.focus(); }; }, []);
  return <div className="ow-backdrop"><div className="ow-dialog" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button className="op-btn" aria-label="Close dialog" onClick={onClose}>×</button></header>{children}</div></div>;
}
export function WorkspaceSummary() {
  const [data, setData] = useState<any>(); const [error, setError] = useState("");
  useEffect(() => { void api<any>("/owner/dashboard").then(r => setData(r.data)).catch(e => setError(e.message)); }, []);
  return <section className="op-card ow-page"><h2>Owner Dashboard</h2><Notices error={error} /><div className="ow-metrics">{Object.entries(data?.summary || {}).map(([key, value]) => <article key={key}><span>{key.replace(/([A-Z])/g, " $1")}</span><strong>{String(value)}</strong></article>)}</div><p>Dashboard visibility follows your team role. Use the sidebar for your permitted modules.</p></section>;
}
