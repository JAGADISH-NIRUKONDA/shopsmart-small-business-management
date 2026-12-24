import crypto from "node:crypto";

export function normalizeSku(sku: string): string {
  return sku.trim().toUpperCase().replace(/\s+/g, "-");
}

function toCode(value: string, maxLength: number): string {
  const cleaned = value.toUpperCase().replace(/[^A-Z0-9]+/g, "");
  return cleaned.slice(0, maxLength);
}

export function generateSku(name: string, prefix?: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .map((word) => toCode(word, 3))
    .filter(Boolean);

  const namePart =
    words.length >= 2
      ? words.slice(0, 2).join("")
      : (words[0] ?? "PRD");

  const prefixPart = prefix ? toCode(prefix, 4) : "";
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();

  return prefixPart ? `${prefixPart}-${namePart}-${suffix}` : `${namePart}-${suffix}`;
}
