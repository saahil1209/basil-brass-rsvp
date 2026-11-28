import { VIP_FALSE_VALUES, VIP_TRUE_VALUES } from "./columns";

const EMAIL_PATTERN = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;

export function normaliseEmail(value: string): string {
  return value.trim().replace(/^mailto:/i, "").toLowerCase();
}

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value);
}

export type VipParse = { readonly ok: true; readonly value: boolean } | { readonly ok: false };

/** yes/no, y/n, true/false, 1/0. Blank means not VIP. */
export function parseVip(raw: string): VipParse {
  const value = raw.trim().toLowerCase();
  if (value === "") return { ok: true, value: false };
  if (VIP_TRUE_VALUES.includes(value)) return { ok: true, value: true };
  if (VIP_FALSE_VALUES.includes(value)) return { ok: true, value: false };
  return { ok: false };
}

export type NumberParse =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly reason: "missing" | "non-numeric" | "not-positive" | "not-whole" };

const NUMBER_PATTERN = /^(-?\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes|m)?$/i;

export function parsePositiveNumber(raw: string, options: { wholeNumber: boolean }): NumberParse {
  const value = raw.trim();
  if (value === "") return { ok: false, reason: "missing" };
  const match = NUMBER_PATTERN.exec(value);
  if (!match || match[1] === undefined) return { ok: false, reason: "non-numeric" };
  const number = Number(match[1]);
  if (!Number.isFinite(number)) return { ok: false, reason: "non-numeric" };
  if (number <= 0) return { ok: false, reason: "not-positive" };
  if (options.wholeNumber && !Number.isInteger(number)) return { ok: false, reason: "not-whole" };
  return { ok: true, value: number };
}

export function numberProblem(label: string, reason: Exclude<NumberParse, { ok: true }>["reason"]): string {
  switch (reason) {
    case "missing":
      return `${label} is missing`;
    case "non-numeric":
      return `${label} must be a number`;
    case "not-positive":
      return `${label} must be greater than zero`;
    case "not-whole":
      return `${label} must be a whole number`;
  }
}
