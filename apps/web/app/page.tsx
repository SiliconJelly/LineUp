/**
 * The web scaffold: a single placeholder page, built out after the mobile
 * sprint (docs/ROADMAP.md). In this architecture the web app is a pure
 * frontend — it reaches data only through the backend's HTTP APIs
 * (frontend → backend API → database), never the database directly.
 */

// A couple of Floodlit colours, inline — the web app owns its own styling.
const c = { bg: '#0B0F0E', ink: '#F2F5F3', inkDim: '#9AA5A0', inkFaint: '#5C6763', accent: '#36E0A0' };

export default function Home() {
  return (
    <main
      style={{
        minHeight: '100vh',
        background: c.bg,
        color: c.ink,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: 48,
      }}
    >
      <span style={{ color: c.accent, fontWeight: 700, letterSpacing: 1 }}>LINEUP</span>
      <h1 style={{ margin: 0, fontSize: 40 }}>Football at Dhaka&rsquo;s turfs</h1>
      <p style={{ color: c.inkDim, margin: 0 }}>Web scaffold — the full surface is built after the mobile sprint.</p>
      <small style={{ color: c.inkFaint }}>Talks to the backend over its HTTP API; no direct database or shared-package access.</small>
    </main>
  );
}
