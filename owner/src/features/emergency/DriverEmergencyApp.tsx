import { useEffect, useState } from "react";
import {
  AlertTriangle,
  MapPin,
  PhoneCall,
  Power,
  ShieldAlert,
  Upload,
} from "lucide-react";
import { driverPortalApi } from "../../api";

export function DriverEmergencyApp({ onExit }: { onExit: () => void }) {
  const [loggedIn, setLoggedIn] = useState(false);
  const [contactOrLicence, setContactOrLicence] = useState("");
  const [pin, setPin] = useState("");
  const [me, setMe] = useState<any>(null);
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [speed, setSpeed] = useState("");
  const [incidentType, setIncidentType] = useState("Mechanical Breakdown");
  const [severity, setSeverity] = useState("High");
  const [description, setDescription] = useState("");
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function refreshMe() {
    const res = await driverPortalApi.me();
    setMe(res.data);
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await driverPortalApi.login(contactOrLicence, pin);
      await refreshMe();
      setLoggedIn(true);
    } catch (err: any) {
      setError(err?.message || "Driver login failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggleShift(action: "start" | "end") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await driverPortalApi.toggleShift(
        action,
        me?.activeTrips?.[0]?.id || null,
      );
      await refreshMe();
      setNotice(
        action === "start"
          ? "Active work shift started — location sharing enabled."
          : "Shift ended — location tracking stopped.",
      );
    } catch (err: any) {
      setError(err?.message || "Failed to update work shift");
    } finally {
      setBusy(false);
    }
  }

  async function pushGps() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!navigator.geolocation)
        throw new Error("Geolocation is unavailable on this device.");
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          timeout: 10000,
          maximumAge: 0,
          enableHighAccuracy: true,
        });
      });
      await driverPortalApi.submitLocation({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracyMeters: pos.coords.accuracy,
        ...(pos.coords.speed === null
          ? {}
          : { speedKmh: pos.coords.speed * 3.6 }),
      });
      setLat(String(pos.coords.latitude));
      setLng(String(pos.coords.longitude));
      setSpeed(pos.coords.speed === null ? "" : String(pos.coords.speed * 3.6));
      setNotice("Device location shared successfully.");
    } catch (err: any) {
      setError(err?.message || "Failed to share location");
    } finally {
      setBusy(false);
    }
  }

  async function sendEmergency(e: React.FormEvent) {
    e.preventDefault();
    if (!me?.assignedVehicle?.id) {
      setError("No active assigned vehicle found");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await driverPortalApi.reportIncident({
        vehicleId: me.assignedVehicle.id,
        tripId: me.activeTrips?.[0]?.id || null,
        incidentType,
        severity,
        description,
        ...(lat && lng
          ? { latitude: Number(lat), longitude: Number(lng) }
          : {}),
        photoAttachmentIds: attachmentIds,
        assistanceRequired: {
          mechanic: incidentType === "Mechanical Breakdown",
          towing: incidentType === "Vehicle Accident",
          replacement: severity === "Critical",
          medicalOrPolice:
            severity === "Critical" || incidentType === "Medical Emergency",
        },

      });
      setNotice(
        `SOS Alert submitted (${res.data?.sosReference})! Owner & Operator notified.`,
      );
      setDescription("");
      setAttachmentIds([]);
      await refreshMe();
    } catch (err: any) {
      setError(err?.message || "Failed to submit SOS");
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await driverPortalApi.uploadAttachment(file);
      setAttachmentIds((prev) => [...prev, res.data.id]);
      setNotice(`Photo uploaded (${file.name}).`);
    } catch (err: any) {
      setError(err?.message || "Photo upload failed");
    }
  }

  useEffect(() => {
    setError("");
  }, [loggedIn]);

  if (!loggedIn) {
    return (
      <main
        style={{
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          padding: 20,
          background: "#0f2744",
        }}
      >
        <section
          style={{
            width: "min(100%, 410px)",
            background: "#ffffff",
            borderRadius: 16,
            padding: 28,
            display: "grid",
            gap: 14,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <h1 style={{ margin: 0, fontSize: 20, color: "#0f2744" }}>
              Driver Shift & SOS Portal
            </h1>
            <button type="button" className="op-btn" onClick={onExit}>
              Back to Owner
            </button>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: "var(--op-muted)" }}>
            Sign in with your driver phone or licence number and Portal PIN
            assigned by your vehicle owner.
          </p>
          <form onSubmit={handleLogin} style={{ display: "grid", gap: 10 }}>
            <label className="op-field">
              Phone or Licence Number
              <input
                required
                value={contactOrLicence}
                onChange={(e) => setContactOrLicence(e.target.value)}
                placeholder="9876543210 or MH12..."
              />
            </label>
            <label className="op-field">
              Driver PIN
              <input
                required
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="4+ digit PIN"
              />
            </label>
            {error && <div className="op-alert error">{error}</div>}
            <button className="op-btn primary" disabled={busy}>
              {busy ? "Signing in..." : "Enter Driver Console"}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: 16,
        display: "grid",
        gap: 14,
      }}
    >
      <div
        className="op-card"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          background: "#0f2744",
          color: "#fff",
        }}
      >
        <div>
          <div style={{ fontSize: 12, opacity: 0.8 }}>
            DRIVER MOBILE CONSOLE
          </div>
          <div style={{ fontWeight: 700, fontSize: 17 }}>
            {me?.driver?.fullName} ·{" "}
            {me?.assignedVehicle?.registration || "No Vehicle"}
          </div>
        </div>
        <button type="button" className="op-btn" onClick={onExit}>
          Exit
        </button>
      </div>

      <div
        className="op-alert warn"
        style={{
          display: "flex",
          gap: 8,
          alignItems: "center",
          fontSize: 12.5,
        }}
      >
        <PhoneCall size={16} /> Life-threatening emergency? Call{" "}
        <strong>112</strong> (Police/Emergency) or <strong>108</strong>{" "}
        (Ambulance) immediately.
      </div>

      {error && <div className="op-alert error">{error}</div>}
      {notice && <div className="op-alert success">{notice}</div>}

      <div className="op-card" style={{ display: "grid", gap: 10 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div>
            <strong>Work Shift & GPS Privacy Control</strong>
            <div style={{ fontSize: 12.5, color: "var(--op-muted)" }}>
              Location updates are only accepted while your work shift is
              active.
            </div>
          </div>
          {me?.driver?.portalShiftActive ? (
            <button
              type="button"
              className="op-btn"
              onClick={() => void toggleShift("end")}
              style={{ borderColor: "#b42318", color: "#b42318" }}
            >
              <Power size={15} /> End Shift
            </button>
          ) : (
            <button
              type="button"
              className="op-btn primary"
              onClick={() => void toggleShift("start")}
            >
              <Power size={15} /> Start Shift
            </button>
          )}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr 90px auto",
            gap: 8,
            alignItems: "end",
          }}
        >
          <label className="op-field">
            Lat
            <input value={lat} readOnly />
          </label>
          <label className="op-field">
            Lng
            <input value={lng} readOnly />
          </label>
          <label className="op-field">
            km/h
            <input value={speed} readOnly />
          </label>
          <button
            type="button"
            className="op-btn primary"
            disabled={!me?.driver?.portalShiftActive || busy}
            onClick={() => void pushGps()}
          >
            <MapPin size={15} /> Send Ping
          </button>
        </div>
      </div>

      <form
        onSubmit={sendEmergency}
        className="op-card"
        style={{ display: "grid", gap: 10, borderLeft: "4px solid #b42318" }}
      >
        <h3
          style={{
            margin: 0,
            color: "#b42318",
            display: "flex",
            gap: 6,
            alignItems: "center",
          }}
        >
          <ShieldAlert size={18} /> One-Tap SOS & Breakdown / Accident Report
        </h3>
        <div
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}
        >
          <label className="op-field">
            Incident Type
            <select
              value={incidentType}
              onChange={(e) => setIncidentType(e.target.value)}
            >
              <option value="Mechanical Breakdown">Mechanical Breakdown</option>
              <option value="Tyre Puncture">Tyre Puncture</option>
              <option value="Vehicle Accident">Accident</option>
              <option value="Driver Emergency">Driver SOS</option>
              <option value="Medical Emergency">Medical Emergency</option>
            </select>
          </label>
          <label className="op-field">
            Severity
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
            >
              <option value="Medium">Medium</option>
              <option value="High">High</option>
              <option value="Critical">Critical</option>
            </select>
          </label>
        </div>
        <label className="op-field">
          What happened? *
          <input
            required
            minLength={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe issue, injuries, or location landmark..."
          />
        </label>
        <label className="op-field">
          <span
            style={{ display: "inline-flex", gap: 6, alignItems: "center" }}
          >
            <Upload size={14} /> Upload Photo (Optional)
          </span>
          <input
            type="file"
            accept="image/*,.pdf"
            onChange={(e) => void handleFileUpload(e)}
          />
        </label>
        <button
          type="submit"
          className="op-btn primary"
          disabled={busy}
          style={{ background: "#b42318", borderColor: "#b42318" }}
        >
          <AlertTriangle size={15} /> Send SOS Alert to Owner & Operator
        </button>
      </form>

      <div className="op-card" style={{ fontSize: 13 }}>
        <strong>Direct Contacts:</strong> Owner: {me?.contacts?.owner?.name} (
        {me?.contacts?.owner?.phone || "N/A"}) · Operator:{" "}
        {me?.contacts?.operator?.company || "Unassigned"} (
        {me?.contacts?.operator?.phone || "N/A"})
      </div>
      <details className="op-card">
        <summary>Emergency coordination history</summary>
        <button
          type="button"
          onClick={() =>
            void refreshMe().catch((e) =>
              setError(e.message || "Could not refresh persisted history"),
            )
          }
        >
          Refresh emergency history
        </button>
        {(me?.reservations || []).map((r: any) => (
          <p key={r._id}>
            Replacement vehicle {r.vehicleId}: {r.status} · {r.releaseReason}
          </p>
        ))}
        {(me?.workflowHistory || []).map((event: any) => (
          <p key={event._id}>
            {new Date(event.createdAt).toLocaleString()} · {event.action} ·{" "}
            {event.notes}
          </p>
        ))}
      </details>
    </main>
  );
}
