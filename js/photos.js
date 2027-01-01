/* Product photos on Quick sale and in the cart.
 * A photo taken on this till is in the product. One from mwakete.com is an address: the first time it is needed a small
 * copy is made and kept on this device, so it also shows offline and is downloaded once. The copies have a database of
 * their own. They never go into the product: a picture there counts as the shop's own photo and would be sent online.
 * No photo, or one that cannot be loaded: the first letter of the name. */
const PhotosCore = (() => {
  const SIZE = 96; // the size of a photo added on the till
  const COLOURS = 6;

  const letter = (name) => {
    const first = Array.from(String(name || "").trim()).find((c) =>
      /[\p{L}\p{N}]/u.test(c),
    );
    return first ? first.toUpperCase() : "?";
  };
  /* The same name always has the same colour. */
  const colour = (name) => {
    let n = 0;
    for (const c of String(name || "")
      .trim()
      .toLowerCase())
      n = (n * 31 + c.codePointAt(0)) % 9973;
    return n % COLOURS;
  };
  const kind = (image) =>
    typeof image !== "string"
      ? "none"
      : /^data:image\/(jpeg|png|webp);base64,/.test(image)
        ? "own"
        : /^https:\/\//.test(image)
          ? "online"
          : "none";
  /* Addresses to try, the smallest download first. The two photo hosts can send a small version. */
  function sources(url) {
    let small = "";
    if (/^https:\/\/res\.cloudinary\.com\//.test(url))
      small = url.replace(
        "/image/upload/",
        `/image/upload/c_fill,w_${SIZE},h_${SIZE},q_auto,f_jpg/`,
      );
    else if (/^https:\/\/lh3\.googleusercontent\.com\//.test(url))
      small = url.replace(/=[^/=]*$/, "") + "=s" + SIZE;
    return small && small !== url ? [small, url] : [url];
  }
  /* The square in the middle of a picture. */
  function square(w, h) {
    const s = Math.min(w, h);
    return { x: (w - s) / 2, y: (h - s) / 2, s };
  }
  return { SIZE, COLOURS, letter, colour, kind, sources, square };
})();

const Photos = (() => {
  const C = PhotosCore;
  const NAME = "mwakete-pos-photos";
  const AT_ONCE = 3; // downloads at a time, for slow connections
  const TIMEOUT_MS = 20000;
  const copies = new Map(); // address -> small copy
  const failed = new Set(); // not tried again until the internet is back or the app is opened again
  const waiting = [];
  const asked = new Set();
  let db = null;
  let active = 0;
  let enabled = true;
  let planned = false;

  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const img = (src) => `<img src="${esc(src)}" alt="" decoding="async">`;

  /* The picture of a product, or "" when photos are switched off. The name is beside it, so it is hidden from screen readers. */
  function html(p, cls = "") {
    if (!enabled || !p) return "";
    const kind = C.kind(p.image);
    const src = kind === "own" ? p.image : copies.get(p.image) || "";
    const later = kind === "online" && !src;
    if (later) soon();
    return `<i class="p-photo c${C.colour(p.name)}${cls ? " " + cls : ""}" aria-hidden="true" data-letter="${esc(C.letter(p.name))}"${later ? ` data-photo-url="${esc(p.image)}"` : ""}>${src ? img(src) : ""}</i>`;
  }

  /* ---------- the copies on this device: without them (private mode, full disk) photos still show online ---------- */
  function open() {
    return new Promise((resolve) => {
      try {
        const r = indexedDB.open(NAME, 1);
        r.onupgradeneeded = () =>
          r.result.createObjectStore("photos", { keyPath: "url" });
        r.onsuccess = () => resolve(r.result);
        r.onerror = r.onblocked = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }
  function load() {
    return new Promise((resolve) => {
      if (!db) return resolve();
      const r = db.transaction("photos").objectStore("photos").getAll();
      r.onsuccess = () => {
        for (const x of r.result) copies.set(x.url, x.data);
        resolve();
      };
      r.onerror = () => resolve();
    });
  }
  function write(fn) {
    if (!db) return;
    try {
      fn(db.transaction("photos", "readwrite").objectStore("photos"));
    } catch (e) {
      /* the copy stays in memory for this visit */
    }
  }
  /* Copies of photos no product uses any more are removed. */
  function tidy(products) {
    const used = new Set(products.map((p) => p && p.image));
    const old = [...copies.keys()].filter((u) => !used.has(u));
    if (!old.length) return;
    old.forEach((u) => copies.delete(u));
    write((s) => old.forEach((u) => s.delete(u)));
  }

  /* ---------- making a copy ---------- */
  function fetchImage(src, cors) {
    return new Promise((resolve, reject) => {
      const i = new Image();
      const t = setTimeout(() => {
        i.src = "";
        reject(new Error("slow"));
      }, TIMEOUT_MS);
      if (cors) i.crossOrigin = "anonymous";
      i.onload = () => (clearTimeout(t), resolve(i));
      i.onerror = () => (clearTimeout(t), reject(new Error("no photo")));
      i.src = src;
    });
  }
  async function copy(url) {
    for (const src of C.sources(url)) {
      try {
        const i = await fetchImage(src, true);
        const c = document.createElement("canvas");
        c.width = c.height = C.SIZE;
        const x = c.getContext("2d");
        x.fillStyle = "#fff"; // behind a see-through picture
        x.fillRect(0, 0, C.SIZE, C.SIZE);
        const q = C.square(i.naturalWidth, i.naturalHeight);
        x.drawImage(i, q.x, q.y, q.s, q.s, 0, 0, C.SIZE, C.SIZE);
        const data = c.toDataURL("image/jpeg", 0.7);
        copies.set(url, data);
        write((s) => s.put({ url, data }));
        return;
      } catch (e) {
        /* the next address */
      }
    }
    failed.add(url);
  }
  function next() {
    while (active < AT_ONCE && waiting.length) {
      const url = waiting.shift();
      active++;
      copy(url).then(() => {
        active--;
        asked.delete(url);
        paint();
        next();
      });
    }
  }
  /* Fills in the photos on the screen that were not there yet, and asks for the ones still missing. */
  function paint() {
    planned = false;
    if (!enabled) return;
    for (const el of document.querySelectorAll(".p-photo[data-photo-url]")) {
      const url = el.dataset.photoUrl;
      const data = copies.get(url);
      if (data) {
        el.innerHTML = img(data);
        el.removeAttribute("data-photo-url");
      } else if (!failed.has(url) && !asked.has(url) && navigator.onLine) {
        asked.add(url);
        waiting.push(url);
      }
    }
    next();
  }
  function soon() {
    if (planned) return;
    planned = true;
    setTimeout(paint, 0);
  }

  /* ---------- the sharp copy of a photo added on this till ----------
   * A product keeps a photo of 96 pixels, so the till stays fast. That is too small for the online store, so a larger one
   * waits here until Publish has sent it. A database of its own; not in backups or the cloud. Without it (private mode,
   * full disk) the small photo is sent. of: the small photo it belongs to, so an older one is never sent. */
  const SHARP_NAME = "mwakete-pos-photos-sharp";
  const SHARP_MAX = 150; // the oldest make way: most shops never publish
  let sharpDb = null;
  function openSharp() {
    if (!sharpDb)
      sharpDb = new Promise((resolve) => {
        try {
          const r = indexedDB.open(SHARP_NAME, 1);
          r.onupgradeneeded = () =>
            r.result.createObjectStore("sharp", { keyPath: "id" });
          r.onsuccess = () => resolve(r.result);
          r.onerror = r.onblocked = () => resolve(null);
        } catch (e) {
          resolve(null);
        }
      });
    return sharpDb;
  }
  async function sharp(mode, fn) {
    const d = await openSharp();
    if (!d) return null;
    return new Promise((resolve) => {
      try {
        const t = d.transaction("sharp", mode);
        const r = fn(t.objectStore("sharp"));
        t.oncomplete = () => resolve(r ? r.result : null);
        t.onerror = t.onabort = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }
  async function keepSharp(id, of, data) {
    if (!id || !of || !data) return;
    await sharp("readwrite", (s) => s.put({ id, of, data, at: Date.now() }));
    const count = await sharp("readonly", (s) => s.count());
    if (!(count > SHARP_MAX)) return;
    const ages = [];
    await sharp("readonly", (s) => {
      s.openCursor().onsuccess = (e) => {
        const c = e.target.result;
        if (!c) return;
        ages.push([c.value.at, c.key]);
        c.continue();
      };
    });
    const old = ages.sort((a, b) => a[0] - b[0]).slice(0, count - SHARP_MAX);
    await sharp("readwrite", (s) => old.forEach((x) => s.delete(x[1])));
  }
  async function sharpOf(p) {
    const r = await sharp("readonly", (s) => s.get(p.id));
    return r && r.of === p.image ? r.data : "";
  }
  const dropSharp = (id) => sharp("readwrite", (s) => s.delete(id));

  /* Returns true when the screens have to be drawn again. */
  function use(on) {
    const changed = enabled !== on;
    enabled = on;
    return changed;
  }
  async function init() {
    use((await POSDB.get("settings", "productPhotos"))?.value !== false);
    db = await open();
    await load();
    tidy(await POSDB.all("products"));
    window.addEventListener("online", () => {
      failed.clear();
      paint();
    });
    // A picture that cannot be shown makes way for the letter behind it.
    document.addEventListener(
      "error",
      (e) => {
        if (e.target.matches && e.target.matches(".p-photo > img"))
          e.target.remove();
      },
      true,
    );
  }
  /* Both kinds of photo copies (erase-ui.js). */
  async function erase() {
    enabled = false;
    await sharp("readwrite", (s) => s.clear());
    if (db)
      await new Promise((resolve, reject) => {
        const t = db.transaction("photos", "readwrite");
        t.objectStore("photos").clear();
        t.oncomplete = resolve;
        t.onerror = t.onabort = () => reject(t.error || new Error("storage"));
      });
  }
  return { init, html, use, keepSharp, sharpOf, dropSharp, erase };
})();
if (typeof module !== "undefined") module.exports = PhotosCore;
