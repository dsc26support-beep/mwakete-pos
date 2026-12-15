/* BrandCore — pure helpers for the store name and logo. No DOM. Unit tested in Node.
 * The logo is a small picture kept on this device as a data URL. SVG is refused (it can carry script). */
(function (root) {
  const MAX_SIDE = 256; // longest side after resizing, in pixels
  const MAX_FILE = 5 * 1024 * 1024; // largest picture we will open, in bytes
  const MAX_DATA = 400000; // largest stored logo, in characters
  const TYPES = ["image/png", "image/jpeg", "image/webp"];
  const DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

  /* "Sunrise Fish Market" -> "SF". One word -> first two letters. Nothing usable -> "M". */
  function initials(name) {
    const words = String(name == null ? "" : name)
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter(Boolean);
    if (!words.length) return "M";
    const chars = Array.from(words[0]);
    const letters =
      words.length > 1
        ? chars[0] + Array.from(words[1])[0]
        : chars.slice(0, 2).join("");
    return letters.toUpperCase();
  }

  /* Keep the shape, never enlarge. */
  function fitSize(w, h, max) {
    const m = max || MAX_SIDE;
    const W = Number(w),
      H = Number(h);
    if (!(W > 0) || !(H > 0)) return { width: 0, height: 0 };
    const scale = Math.min(1, m / Math.max(W, H));
    return {
      width: Math.max(1, Math.round(W * scale)),
      height: Math.max(1, Math.round(H * scale)),
    };
  }

  /* file: {type, size}. */
  function validateFile(file) {
    if (!file || !TYPES.includes(file.type))
      return { ok: false, error: "Choose a PNG, JPG or WebP picture." };
    if (!(file.size > 0)) return { ok: false, error: "That file is empty." };
    if (file.size > MAX_FILE)
      return {
        ok: false,
        error: "That picture is too big. Choose one under 5 MB.",
      };
    return { ok: true };
  }

  /* Returns the logo only if it is a small PNG/JPEG/WebP data URL, else "". */
  function safeLogo(v) {
    return typeof v === "string" && v.length <= MAX_DATA && DATA_URL.test(v)
      ? v
      : "";
  }

  /* Clean a stored/cached brand record. */
  function normalise(rec) {
    const r = rec && typeof rec === "object" ? rec : {};
    const name = String(r.name == null ? "" : r.name)
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim()
      .slice(0, 100);
    return { name, logo: safeLogo(r.logo), initials: initials(name) };
  }

  const api = {
    MAX_SIDE,
    MAX_FILE,
    MAX_DATA,
    TYPES,
    initials,
    fitSize,
    validateFile,
    safeLogo,
    normalise,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BrandCore = api;
})(typeof window !== "undefined" ? window : globalThis);
