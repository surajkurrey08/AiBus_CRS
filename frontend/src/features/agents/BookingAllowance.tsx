import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { backgroundRefresh } from "../../utils/background-refresh";
type Allowance = {
  day: string;
  limitPaise: number | null;
  usedPaise: number;
  remainingPaise: number | null;
  allowancePaise: number;
  confirmedPaise: number;
  commissionPaise: number;
  netPayablePaise: number;
  revision: number;
};
const money = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    n / 100,
  );
export function BookingAllowance({
  agentId,
  agencyAgent = false,
}: {
  agentId?: string;
  agencyAgent?: boolean;
}) {
  const path = agentId
    ? `/operator/staff/${agentId}/booking-limit`
    : agencyAgent
      ? "/agent/booking-limit"
      : "/operator/my-booking-limit";
  const [value, setValue] = useState<Allowance>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState("3000");
  const [restore, setRestore] = useState("");
  const [received, setReceived] = useState("");
  const [reference, setReference] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () =>
      api<Allowance>(path, { signal: controller.signal }).then(({ data }) => {
        if (!controller.signal.aborted) {
          setValue(data);
          setError("");
        }
      });
    void refresh().catch((e) => {
      if (!controller.signal.aborted) setError(e.message);
    });
    backgroundRefresh(controller.signal, refresh);
    return () => controller.abort();
  }, [path, revision]);
  const change = async (unlimited: boolean, restoration: boolean) => {
    if (!value || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const paise = (s: string) => {
        if (!/^\d+(\.\d{1,2})?$/.test(s))
          throw new Error("Enter a valid rupee amount (maximum two decimals)");
        return Math.round(Number(s) * 100);
      };
      await api(path, {
        method: "PATCH",
        body: JSON.stringify({
          revision: value.revision,
          reference,
          ...(restoration
            ? { restorePaise: paise(restore), receivedPaise: paise(received) }
            : { limitPaise: unlimited ? null : paise(limit) }),
        }),
      });
      setRevision((n) => n + 1);
      setNotice("Allowance updated. Audit record saved.");
      setReference("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="booking-records" aria-label="Booking limit">
      <h3>Booking limit</h3>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {value && (
        <>
          <div className="allowance-metrics">
            <div>
              <span>Booking limit</span>
              <strong>
                {value.limitPaise === null
                  ? "Unlimited"
                  : money(value.limitPaise)}
              </strong>
            </div>
            <div>
              <span>Used</span>
              <strong>{money(value.usedPaise)}</strong>
            </div>
            <div className="allowance-remaining">
              <span>Remaining</span>
              <strong>
                {value.remainingPaise === null
                  ? "Unlimited"
                  : money(value.remainingPaise)}
              </strong>
            </div>
          </div>
          {value.remainingPaise !== null && (
            <div className="allowance-usage">
              <progress
                aria-label="Booking allowance used"
                max={Math.max(
                  1,
                  (value.limitPaise || 0) + (value.allowancePaise || 0),
                )}
                value={Math.min(
                  value.usedPaise || 0,
                  (value.limitPaise || 0) + (value.allowancePaise || 0),
                )}
              />
            </div>
          )}
          <div className="allowance-sales">
            <div>
              <span>Confirmed sales</span>
              <strong>{money(value.confirmedPaise)}</strong>
            </div>
            <div>
              <span>Commission earned</span>
              <strong>{money(value.commissionPaise)}</strong>
            </div>
            <div>
              <span>Net sales payable</span>
              <strong>{money(value.netPayablePaise)}</strong>
            </div>
          </div>
          {value.remainingPaise === 0 && (
            <p role="alert">
              Limit reached. Contact your operator with your remittance
              reference to restore allowance.
            </p>
          )}
          {agentId && (
            <div className="booking-allowance-controls">
              <p>
                Only restore allowance after independently checking receipt of
                the agent's payment. This records an acknowledgement; it does
                not transfer money or settle a ledger balance.
              </p>
              <label>
                Booking limit (₹)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={limit}
                  onChange={(e) => setLimit(e.target.value)}
                />
              </label>
              <label>
                Reason / payment reference
                <input
                  maxLength={240}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </label>
              <button
                className="btn secondary"
                disabled={busy || reference.trim().length < 5}
                onClick={() => void change(false, false)}
              >
                Set booking limit
              </button>
              <button
                className="btn secondary"
                disabled={busy || reference.trim().length < 5}
                onClick={() => void change(true, false)}
              >
                Remove limit
              </button>
              <label>
                Verified amount received (₹)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={received}
                  onChange={(e) => setReceived(e.target.value)}
                />
              </label>
              <label>
                Additional booking allowance (₹)
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={restore}
                  onChange={(e) => setRestore(e.target.value)}
                />
              </label>
              <button
                className="btn primary"
                disabled={
                  busy || !received || !restore || reference.trim().length < 5
                }
                onClick={() => void change(false, true)}
              >
                Acknowledge receipt & restore allowance
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
