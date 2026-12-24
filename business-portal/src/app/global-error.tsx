"use client";

// Last-resort page when the root layout itself fails. It must bring its own <html> and <body>, and cannot rely on app styles.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, background: "#f5f6f8", color: "#1c2026", fontFamily: "system-ui, sans-serif", textAlign: "center" }}>
        <main>
          <h1 style={{ fontSize: "1.5rem", margin: "0 0 8px" }}>Something went wrong</h1>
          <p style={{ margin: "0 0 20px", color: "#59616e" }}>We could not load the portal. Check your connection and try again.</p>
          <button type="button" onClick={reset} style={{ minHeight: 48, padding: "0 24px", border: 0, borderRadius: 10, background: "#14284b", color: "#fff", font: "600 1rem system-ui, sans-serif", cursor: "pointer" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
