import { ThemeSwitch } from "./ThemeSwitch";
import { UploadForm } from "./UploadForm";

export default function HomePage() {
  return (
    <main className="shell narrow">
      <div className="topbar">
        <div className="brand">
          <strong>Basil &amp; Brass</strong> RSVP desk
        </div>
        <ThemeSwitch />
      </div>
      <h1>Upload a guest roster</h1>
      <p className="lede">
        Upload the event&apos;s .xlsx roster. Every guest gets an invite by email, non-replies are chased automatically, and the
        host receives the final headcount and dietary summary when the RSVP window closes.
      </p>
      <UploadForm />
      <p className="small muted" style={{ marginTop: 28 }}>
        The file needs a <strong>Guests</strong> sheet (Guest ID, Name, Email, VIP) and an <strong>Event</strong> sheet with one
        row (Event ID, Event name, Venue capacity, Host email, Reminder gap, RSVP window, in minutes).
      </p>
    </main>
  );
}
