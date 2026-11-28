"use client";

import { useRef, useState, type DragEvent, type FormEvent } from "react";

interface Accepted {
  ok: true;
  runId: string;
  eventId: string;
  guestCount: number;
  closesAt: string;
  statusUrl: string;
}

interface Rejected {
  ok: false;
  details?: string[];
  errors?: { message: string }[];
  error?: string;
}

type Result = Accepted | Rejected;

function problems(result: Rejected): string[] {
  if (result.details && result.details.length > 0) return result.details;
  if (result.errors && result.errors.length > 0) return result.errors.map((e) => e.message);
  return [result.error ?? "The upload failed."];
}

export function UploadForm() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const input = useRef<HTMLInputElement>(null);

  function pick(files: FileList | null) {
    setFile(files?.[0] ?? null);
    setResult(null);
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    pick(event.dataTransfer.files);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setResult(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/upload", { method: "POST", body });
      const data = (await response.json().catch(() => ({ ok: false, error: "The server returned an unreadable response." }))) as Result;
      setResult(data);
    } catch {
      setResult({ ok: false, error: "Could not reach the server. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <form className="card stack" onSubmit={onSubmit}>
        <label
          className={`drop${dragging ? " active" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <input ref={input} type="file" name="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => pick(e.target.files)} />
          <span className="name">{file ? file.name : "Choose an .xlsx file"}</span>
          <span className="hint">{file ? `${(file.size / 1024).toFixed(1)} KB` : "or drag it here (max 5 MB)"}</span>
        </label>
        <div className="row">
          <button className="button" type="submit" disabled={!file || busy}>
            {busy ? "Checking roster…" : "Upload and start RSVPs"}
          </button>
          {file && !busy && (
            <button type="button" className="button" style={{ background: "transparent", color: "var(--muted)" }} onClick={() => { setFile(null); setResult(null); if (input.current) input.current.value = ""; }}>
              Clear
            </button>
          )}
        </div>
      </form>

      {result?.ok === true && (
        <div className="notice ok" role="status">
          <h3>Roster accepted. Invites are going out.</h3>
          <p>
            {result.eventId}: {result.guestCount} guests. RSVPs close at {new Date(result.closesAt).toLocaleString()}.
          </p>
          <p>
            <a href={`/events/${result.runId}`}>Open the live status page →</a>
          </p>
        </div>
      )}

      {result?.ok === false && (
        <div className="notice bad" role="alert">
          <h3>The roster was not accepted. No emails were sent to guests.</h3>
          <ul>
            {problems(result).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
