import { MONTH_NAMES } from "./constants.ts";
import type { Direction } from "./types.ts";

export function formatNumber(value: number, decimals: number): string {
  const negative = value < 0;
  const fixed = Math.abs(value).toFixed(decimals);
  const [whole, fraction] = fixed.split(".");
  const withCommas = (whole ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const body = fraction === undefined ? withCommas : `${withCommas}.${fraction}`;
  return negative ? `-${body}` : body;
}

export function formatMeasure(value: number | null, unit: string, decimals: number): string {
  if (value === null) return "—";
  const number = formatNumber(value, decimals);
  if (unit === "%") return `${number}%`;
  if (!unit) return number;
  return `${number} ${unit}`;
}

export function formatTarget(
  target: number | null,
  unit: string,
  decimals: number,
  direction: Direction,
): string {
  if (target === null) return "No annual target";
  const sign = direction === "lower" ? "≤" : "≥";
  return `Target ${sign} ${formatMeasure(target, unit, decimals)}`;
}

export function directionPhrase(direction: Direction): string {
  return direction === "lower" ? "or lower" : "or higher";
}

export function formatDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const monthIndex = Number(match[2]) - 1;
  const month = MONTH_NAMES[monthIndex];
  if (!month) return iso;
  return `${month} ${Number(match[3])}, ${match[1]}`;
}

export function slugify(value: string): string {
  const base = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "item";
}
