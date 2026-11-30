/** Shown by the service worker when a page cannot be loaded without a connection. Static, so it can be stored on the device. */
export default function OfflinePage() {
  return (
    <main style={{ display: "flex", minHeight: "100vh", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, padding: 24, textAlign: "center", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 22, margin: 0 }}>You&apos;re offline</h1>
      <p style={{ maxWidth: 360, margin: 0, color: "#475569" }}>The app needs a connection to load your data. Check your connection, then try again.</p>
      <a href="/dashboard" style={{ padding: "10px 18px", borderRadius: 8, background: "#0f172a", color: "#fff", textDecoration: "none", fontWeight: 600 }}>
        Try again
      </a>
    </main>
  );
}
