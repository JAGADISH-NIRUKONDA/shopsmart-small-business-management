import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateSku, normalizeSku } from "./sku.js";

describe("SKU utility", () => {
  it("normalizes SKU to trimmed uppercase hyphenated string", () => {
    assert.equal(normalizeSku("  wm 001  "), "WM-001");
  });

  it("generates uppercase SKU from product name", () => {
    const sku = generateSku("Wireless Mouse");
    assert.match(sku, /^WIRMOU-[A-F0-9]{6}$/);
  });

  it("includes sanitized prefix when provided", () => {
    const sku = generateSku("USB Cable", "elec");
    assert.match(sku, /^ELEC-USBCAB-[A-F0-9]{6}$/);
  });

  it("falls back to PRD when name has no alphanumeric characters", () => {
    const sku = generateSku("!!!");
    assert.match(sku, /^PRD-[A-F0-9]{6}$/);
  });
});
