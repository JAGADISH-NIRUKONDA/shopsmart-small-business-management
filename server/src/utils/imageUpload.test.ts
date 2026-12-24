import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { saveProductImage } from "./imageUpload.js";

const ONE_PIXEL_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("saveProductImage", () => {
  it("accepts and returns valid https image URLs unchanged", async () => {
    const url = "https://cdn.example.com/mouse.png";
    const result = await saveProductImage(url);
    assert.equal(result, url);
  });

  it("saves valid base64 png image to upload directory", async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "shopsmart-img-"));
    try {
      const result = await saveProductImage(ONE_PIXEL_PNG, tempDir);
      assert.match(result, /^\/uploads\/products\/[0-9a-f-]+\.png$/);
      const savedFile = path.join(tempDir, path.basename(result));
      const stat = await fs.stat(savedFile);
      assert.ok(stat.size > 0);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it("rejects unsupported mime types and invalid strings", async () => {
    await assert.rejects(() => saveProductImage("not-an-image"), /Image must be/);
    await assert.rejects(
      () => saveProductImage("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="),
      /Unsupported image type/
    );
  });
});
