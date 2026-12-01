import type { Metadata } from "next";
import type { ReactNode } from "react";
import { THEME_BOOT_SCRIPT } from "./theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "Basil & Brass RSVP",
  description: "Upload a guest roster and let RSVPs run themselves.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The boot script sets data-theme before React hydrates, so the attribute may differ from the server render.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Constant string from ./theme with no user input: safe to inline. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
