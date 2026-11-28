"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="shell narrow">
      <h1>Something went wrong</h1>
      <p className="muted">The page hit an unexpected problem. Your data is safe.</p>
      <button className="button" onClick={reset}>Try again</button>
    </main>
  );
}
