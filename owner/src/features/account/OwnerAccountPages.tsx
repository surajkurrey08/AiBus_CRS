import { useEffect, useState } from "react";
import { ownerPanelApi } from "../../api";

export function OwnerNotificationsPage({
  onReadChange,
}: {
  onReadChange?: () => void;
}) {
  const [tab, setTab] = useState<"inbox" | "reminders">("inbox");
  const [items, setItems] = useState<any[]>([]);
  const [remConfig, setRemConfig] = useState<any | null>(null);
  const [remLogs, setRemLogs] = useState<any[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function load() {
    try {
      const [nRes, rRes] = await Promise.all([
        ownerPanelApi.notifications(),
        ownerPanelApi.reminders(),
      ]);
      setItems(nRes.data?.items || []);
      setRemConfig(rRes.data?.config || null);
      setRemLogs(rRes.data?.logs || []);
    } catch (e: any) {
      setError(e?.message || "Failed to load notifications");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {notice && <div className="op-alert success">{notice}</div>}
      {error && <div className="op-alert error">{error}</div>}
      <div className="op-card">
        <div className="op-card-header">
          <div className="op-tabs">
            <button className={`op-tab ${tab === "inbox" ? "active" : ""}`} onClick={() => setTab("inbox")}>
              Notifications ({items.filter((i) => !i.readAt).length} unread)
            </button>
            <button className={`op-tab ${tab === "reminders" ? "active" : ""}`} onClick={() => setTab("reminders")}>
              Reminder Schedule & Logs
            </button>
          </div>
          {tab === "reminders" && (
            <button
              className="op-btn primary"
              onClick={async () => {
                const res = await ownerPanelApi.runReminders();
                setNotice(`Evaluated due reminders: ${res.data?.created || 0} logged.`);
                await load();
                onReadChange?.();
              }}
            >
              Run Due Reminders Now
            </button>
          )}
        </div>

        {tab === "inbox" ? (
          !items.length ? (
            <p className="op-empty">You have no notifications yet.</p>
          ) : (
            <div style={{ display: "grid", gap: 10 }}>
              {items.map((n) => (
                <div
                  key={n.id}
                  style={{
                    border: "1px solid var(--op-border)",
                    borderLeft: n.readAt ? "3px solid #cbd5e1" : "4px solid var(--op-navy)",
                    borderRadius: 8,
                    padding: 12,
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <div>
                    <strong>{n.title}</strong>
                    <div style={{ fontSize: 13, color: "var(--op-muted)" }}>{n.message}</div>
                    <div style={{ fontSize: 11.5, color: "var(--op-muted)", marginTop: 4 }}>
                      {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {!n.readAt && (
                    <button
                      className="op-btn"
                      onClick={async () => {
                        await ownerPanelApi.markNotificationRead(n.id);
                        await load();
                        onReadChange?.();
                      }}
                    >
                      Mark Read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            {remConfig && (
              <div style={{ fontSize: 13, color: "var(--op-muted)" }}>
                <strong>Active Lead Schedule:</strong> {(remConfig.leadDays || []).join(", ")} days before expiry ({remConfig.timezone}) ·{" "}
                <strong>Channels:</strong> In-App ({remConfig.channels?.inApp ? "On" : "Off"}), Email ({remConfig.channels?.email ? "On" : "Off"})
              </div>
            )}
            <div className="op-table-wrap">
              <table className="op-table">
                <thead><tr><th>Event</th><th>Due Date</th><th>Lead (Days)</th><th>Channel</th><th>Delivery Status</th><th>Note</th></tr></thead>
                <tbody>
                  {remLogs.map((l) => (
                    <tr key={l.id}>
                      <td>{l.eventType}</td>
                      <td>{l.dueDate}</td>
                      <td>{l.offsetDays}d</td>
                      <td>{l.channel}</td>
                      <td>
                        <span className={`op-badge ${l.deliveryStatus === "Delivered" ? "success" : l.deliveryStatus === "Failed" ? "danger" : "warn"}`}>
                          {l.deliveryStatus}
                        </span>
                      </td>
                      <td>{l.errorMessage || "—"}</td>
                    </tr>
                  ))}
                  {!remLogs.length && <tr><td colSpan={6} className="op-empty">No reminder deliveries logged yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function OwnerProfilePage() {
  const [profile, setProfile] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    ownerPanelApi
      .profile()
      .then((res) => setProfile(res.data))
      .catch((e: any) => setError(e?.message || "Failed to load profile"));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const res = await ownerPanelApi.updateProfile({
        name: profile.name,
        phone: profile.phone,
        companyName: profile.companyName,
        address: profile.address,
        city: profile.city,
        state: profile.state,
        panNumber: profile.panNumber,
        gstNumber: profile.gstNumber,
        bankDetails: profile.bankDetails,
      });
      setProfile(res.data);
      setNotice("Profile & bank payout details updated.");
    } catch (err: any) {
      setError(err?.message || "Failed to update profile");
    } finally {
      setBusy(false);
    }
  }

  if (!profile) return <div className="op-card op-empty">Loading profile...</div>;

  return (
    <form onSubmit={save} className="op-card" style={{ display: "grid", gap: 14 }}>
      <div className="op-card-header">
        <h2>My Profile & Payout Bank Details</h2>
        <span className="op-badge success">{profile.verificationStatus}</span>
      </div>
      {notice && <div className="op-alert success">{notice}</div>}
      {error && <div className="op-alert error">{error}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
        <label className="op-field">
          Full Name
          <input
            required
            value={profile.name || ""}
            onChange={(e) => setProfile({ ...profile, name: e.target.value })}
          />
        </label>
        <label className="op-field">
          Login Email
          <input disabled value={profile.email || ""} />
        </label>
        <label className="op-field">
          Phone
          <input
            value={profile.phone || ""}
            onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
          />
        </label>
        <label className="op-field">
          Company Name
          <input
            value={profile.companyName || ""}
            onChange={(e) => setProfile({ ...profile, companyName: e.target.value })}
          />
        </label>
        <label className="op-field">
          Address
          <input
            value={profile.address || ""}
            onChange={(e) => setProfile({ ...profile, address: e.target.value })}
          />
        </label>
        <label className="op-field">
          City
          <input
            value={profile.city || ""}
            onChange={(e) => setProfile({ ...profile, city: e.target.value })}
          />
        </label>
        <label className="op-field">
          State
          <input
            value={profile.state || ""}
            onChange={(e) => setProfile({ ...profile, state: e.target.value })}
          />
        </label>
        <label className="op-field">
          PAN Number
          <input
            value={profile.panNumber || ""}
            onChange={(e) => setProfile({ ...profile, panNumber: e.target.value })}
          />
        </label>
        <label className="op-field">
          GST Number
          <input
            value={profile.gstNumber || ""}
            onChange={(e) => setProfile({ ...profile, gstNumber: e.target.value })}
          />
        </label>
      </div>

      <h3 style={{ margin: "6px 0 0" }}>Bank & UPI Settlement Details</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
        <label className="op-field">
          Account Holder Name
          <input
            value={profile.bankDetails?.accountHolderName || ""}
            onChange={(e) =>
              setProfile({
                ...profile,
                bankDetails: { ...profile.bankDetails, accountHolderName: e.target.value },
              })
            }
          />
        </label>
        <label className="op-field">
          Bank Name
          <input
            value={profile.bankDetails?.bankName || ""}
            onChange={(e) =>
              setProfile({
                ...profile,
                bankDetails: { ...profile.bankDetails, bankName: e.target.value },
              })
            }
          />
        </label>
        <label className="op-field">
          Account Number (Masked)
          <input
            value={profile.bankDetails?.accountNumberMasked || ""}
            onChange={(e) =>
              setProfile({
                ...profile,
                bankDetails: { ...profile.bankDetails, accountNumberMasked: e.target.value },
              })
            }
          />
        </label>
        <label className="op-field">
          IFSC Code
          <input
            value={profile.bankDetails?.ifscCode || ""}
            onChange={(e) =>
              setProfile({
                ...profile,
                bankDetails: { ...profile.bankDetails, ifscCode: e.target.value },
              })
            }
          />
        </label>
        <label className="op-field">
          UPI ID
          <input
            value={profile.bankDetails?.upiId || ""}
            onChange={(e) =>
              setProfile({
                ...profile,
                bankDetails: { ...profile.bankDetails, upiId: e.target.value },
              })
            }
          />
        </label>
      </div>

      <div>
        <button className="op-btn primary" disabled={busy}>
          {busy ? "Saving..." : "Save Profile"}
        </button>
      </div>
    </form>
  );
}

export function OwnerSupportPage() {
  const [tickets, setTickets] = useState<any[]>([]);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("Settlements");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function load() {
    try {
      const res = await ownerPanelApi.supportTickets();
      setTickets(res.data?.items || []);
    } catch (e: any) {
      setError(e?.message || "Failed to load tickets");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setNotice("");
    setError("");
    try {
      await ownerPanelApi.createSupportTicket({ subject, category, message });
      setNotice("Support ticket logged with CRS Operations.");
      setSubject("");
      setMessage("");
      await load();
    } catch (err: any) {
      setError(err?.message || "Failed to submit ticket");
    }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <form onSubmit={submit} className="op-card" style={{ display: "grid", gap: 12 }}>
        <div className="op-card-header">
          <h2>Help & Support</h2>
        </div>
        {notice && <div className="op-alert success">{notice}</div>}
        {error && <div className="op-alert error">{error}</div>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 220px", gap: 12 }}>
          <label className="op-field">
            Subject *
            <input
              required
              minLength={3}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Settlement discrepancy, vehicle approval..."
            />
          </label>
          <label className="op-field">
            Category
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="Vehicle">Vehicle</option>
              <option value="Bookings">Bookings</option>
              <option value="Settlements">Settlements</option>
              <option value="Account">Account</option>
              <option value="Other">Other</option>
            </select>
          </label>
        </div>
        <label className="op-field">
          Message *
          <textarea
            required
            rows={3}
            minLength={5}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Describe your request clearly..."
          />
        </label>
        <div>
          <button className="op-btn primary">Submit Ticket</button>
        </div>
      </form>

      <div className="op-card">
        <div className="op-card-header">
          <h3>My Support Tickets</h3>
        </div>
        {!tickets.length ? (
          <p className="op-empty">No support tickets raised yet.</p>
        ) : (
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Subject</th>
                  <th>Category</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.id}>
                    <td>{new Date(t.createdAt).toLocaleDateString()}</td>
                    <td><strong>{t.subject}</strong></td>
                    <td>{t.category}</td>
                    <td><span className="op-badge info">{t.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function OwnerSettingsPage() {
  const [prefs, setPrefs] = useState({
    emailNotifications: true,
    bookingAlerts: true,
    settlementAlerts: true,
    defaultDateRange: "thisMonth",
  });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    ownerPanelApi
      .profile()
      .then((res) => {
        if (res.data?.preferences) setPrefs(res.data.preferences);
      })
      .catch(() => {});
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setNotice("");
    setError("");
    try {
      await ownerPanelApi.updateProfile({ preferences: prefs });
      setNotice("Portal settings saved.");
    } catch (err: any) {
      setError(err?.message || "Failed to save settings");
    }
  }

  return (
    <form onSubmit={save} className="op-card" style={{ display: "grid", gap: 12 }}>
      <div className="op-card-header">
        <h2>Owner Portal Settings</h2>
      </div>
      {notice && <div className="op-alert success">{notice}</div>}
      {error && <div className="op-alert error">{error}</div>}
      <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input
          type="checkbox"
          checked={prefs.emailNotifications}
          onChange={(e) =>
            setPrefs({ ...prefs, emailNotifications: e.target.checked })
          }
        />
        Email notifications for settlements & vehicle updates
      </label>
      <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input
          type="checkbox"
          checked={prefs.bookingAlerts}
          onChange={(e) => setPrefs({ ...prefs, bookingAlerts: e.target.checked })}
        />
        New booking alerts
      </label>
      <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input
          type="checkbox"
          checked={prefs.settlementAlerts}
          onChange={(e) =>
            setPrefs({ ...prefs, settlementAlerts: e.target.checked })
          }
        />
        Settlement status notifications
      </label>
      <label className="op-field" style={{ maxWidth: 260 }}>
        Default Dashboard Date Filter
        <select
          value={prefs.defaultDateRange}
          onChange={(e) =>
            setPrefs({ ...prefs, defaultDateRange: e.target.value })
          }
        >
          <option value="today">Today</option>
          <option value="yesterday">Yesterday</option>
          <option value="last7">Last 7 Days</option>
          <option value="thisMonth">This Month</option>
          <option value="lastMonth">Last Month</option>
        </select>
      </label>
      <div>
        <button className="op-btn primary">Save Settings</button>
      </div>
    </form>
  );
}
