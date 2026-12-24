import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const MAX_PRODUCT_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_PRODUCT_IMAGES = 10;

const ALLOWED_MIME_EXTENSIONS = new Map<string, string>([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

const DATA_URL_REGEX = /^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=]+)$/;

export function isValidImageUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export async function saveProductImage(
  image: string,
  uploadDir: string = path.resolve("uploads", "products")
): Promise<string> {
  const trimmed = image.trim();
  if (!trimmed) {
    throw Object.assign(new Error("Image is required"), { status: 400 });
  }

  if (isValidImageUrl(trimmed)) {
    return trimmed;
  }

  const match = DATA_URL_REGEX.exec(trimmed);
  if (!match) {
    throw Object.assign(
      new Error("Image must be an http(s) URL or a valid base64 image data URL"),
      { status: 400 }
    );
  }

  const [, mimeType, base64Data] = match;
  const ext = ALLOWED_MIME_EXTENSIONS.get(mimeType);
  if (!ext) {
    throw Object.assign(
      new Error("Unsupported image type. Allowed: png, jpeg, webp, gif"),
      { status: 400 }
    );
  }

  const buffer = Buffer.from(base64Data, "base64");
  if (buffer.byteLength === 0) {
    throw Object.assign(new Error("Image data is empty"), { status: 400 });
  }
  if (buffer.byteLength > MAX_PRODUCT_IMAGE_BYTES) {
    throw Object.assign(
      new Error("Image exceeds maximum size of 2MB"),
      { status: 400 }
    );
  }

  await fs.mkdir(uploadDir, { recursive: true });
  const filename = `${crypto.randomUUID()}.${ext}`;
  await fs.writeFile(path.join(uploadDir, filename), buffer);

  return `/uploads/products/${filename}`;
}
