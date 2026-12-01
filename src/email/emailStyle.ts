/** Shared palette, fonts and escaping for the HTML emails. Inline styles only: email clients ignore <style>. */
export const COLOR = {
  page: "#f4efe6",
  card: "#fffdf9",
  line: "#e8dfcf",
  ink: "#2a251e",
  muted: "#7a7064",
  brass: "#9a7328",
  brassSoft: "#f5ecd9",
  alert: "#a3322b",
  alertSoft: "#f8e6e3",
  ok: "#2f6b3f",
  okSoft: "#e4f0e6",
  warn: "#8a5a00",
  warnSoft: "#fbefd6",
} as const;

export const SERIF = "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif";
export const SANS = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const MONO = "ui-monospace,'SF Mono',Menlo,Consolas,monospace";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
