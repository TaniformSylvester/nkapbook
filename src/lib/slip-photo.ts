/** The image type from the file's first bytes (never trust the name or the browser's word), or null. */
export function imageType(b: Uint8Array): { mime: string; ext: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: "image/png", ext: "png" };
  const s = String.fromCharCode(...b.slice(0, 12));
  if (s.startsWith("RIFF") && s.endsWith("WEBP")) return { mime: "image/webp", ext: "webp" };
  return null;
}
export const MAX_SLIP_BYTES = 2 * 1024 * 1024;
