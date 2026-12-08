const pending = new Map<string, string>();
/** Persist only an opaque request key and payload digest, never coordinates or passenger data. */
export async function withEmergencyRequestIdentity<T>(scope: string, payload: unknown, work: (key: string) => Promise<T>): Promise<T> {
  const identity = `${scope}:${JSON.stringify(payload)}`;
  let storageKey: string | undefined;
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
    storageKey = `crs-emergency-pending:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2,"0")).join("")}`;
  }
  let key = pending.get(identity);
  try { if (!key && storageKey) key = sessionStorage.getItem(storageKey) || undefined; } catch { /* Browser storage can be unavailable; retain in memory. */ }
  key ||= crypto.randomUUID(); pending.set(identity,key);
  try { if (storageKey) sessionStorage.setItem(storageKey,key); } catch { /* Memory key still protects same-session retries. */ }
  const result = await work(key);
  pending.delete(identity);
  try { if (storageKey) sessionStorage.removeItem(storageKey); } catch { /* No sensitive payload is stored. */ }
  return result;
}
