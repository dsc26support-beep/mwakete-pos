/* BrandUI — shows the store logo and name in the header, on receipts and on the sign-in panel,
 * and lets the owner add or remove the logo in Business setup.
 * Stored on this device (settings key "businessLogo"). A copy of name + logo is kept in localStorage
 * so the first screen can show it before the database has opened. Nothing is sent anywhere. */
const BrandUI = (() => {
  const B = window.BrandCore;
  const CACHE_KEY = "mwakete.brand";
  let current = B.normalise({});

  function readCache() {
    try {
      return B.normalise(JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"));
    } catch (e) {
      return B.normalise({});
    }
  }
  function writeCache(b) {
    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ name: b.name, logo: b.logo }),
      );
    } catch (e) {
      /* storage full or blocked: the database copy is still the real one */
    }
  }

  /* Fill one element with the logo picture, or the initials in a circle. */
  function paintMark(el, b) {
    if (!el) return;
    el.textContent = "";
    el.classList.toggle("has-logo", !!b.logo);
    el.classList.toggle("is-initials", !b.logo && !!b.name);
    if (b.logo) {
      const img = document.createElement("img");
      img.alt = "";
      img.decoding = "async";
      img.src = b.logo;
      el.appendChild(img);
    } else {
      el.textContent = b.name ? b.initials : "M";
    }
  }

  function paintAll() {
    document
      .querySelectorAll("[data-brand-mark]")
      .forEach((el) => paintMark(el, current));
    const n = document.getElementById("brandName");
    const s = document.getElementById("brandSub");
    // The shop's own name everywhere; until there is one, the header asks for it.
    if (n) n.textContent = current.name || "Add your business name";
    if (s) s.textContent = current.name ? "" : "Mwakete POS";
    document
      .querySelector(".topbar .brand")
      ?.classList.toggle("needs-name", !current.name);
    const heading = document.getElementById("pageHeading");
    if (heading)
      heading.textContent = current.name || "Simple sales. Even offline.";
    const footer = document.getElementById("footerName");
    if (footer) footer.textContent = current.name || "Mwakete POS";
    document.title = current.name || "Mwakete POS";
    const rm = document.getElementById("logoRemove");
    if (rm) rm.hidden = !current.logo;
    const st = document.getElementById("logoState");
    if (st)
      st.textContent = current.logo
        ? "Your logo is showing in the header, on receipts and on the sign-in panel."
        : "No logo yet. Your store's initials are shown in a circle instead.";
  }

  async function load() {
    const rows = await POSDB.all("settings");
    const m = Object.fromEntries(rows.map((x) => [x.key, x.value]));
    current = B.normalise({ name: m.businessName, logo: m.businessLogo });
    writeCache(current);
    paintAll();
    return current;
  }

  /* Called by the app whenever it reloads settings (also after the name is saved). */
  async function render() {
    await load();
  }

  /* Puts the logo and name at the top of the receipt viewer. The shared text stays plain text. */
  function decorateReceipt() {
    const body = document.getElementById("receiptBody");
    if (!body) return;
    const old = body.querySelector(".receipt-brand");
    if (old) old.remove();
    if (!current.logo && !current.name) return;
    const box = document.createElement("div");
    box.className = "receipt-brand";
    const mark = document.createElement("span");
    mark.className = "brand-mark";
    paintMark(mark, current);
    box.appendChild(mark);
    if (current.name) {
      const t = document.createElement("strong");
      t.textContent = current.name;
      box.appendChild(t);
    }
    body.insertBefore(box, body.firstChild);
  }

  /* Read a picture file, shrink it to at most 256 px and return a data URL. */
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        try {
          let side = B.MAX_SIDE;
          for (let i = 0; i < 3; i++, side = Math.round(side * 0.65)) {
            const { width, height } = B.fitSize(
              img.naturalWidth,
              img.naturalHeight,
              side,
            );
            const c = document.createElement("canvas");
            c.width = width;
            c.height = height;
            const g = c.getContext("2d");
            g.drawImage(img, 0, 0, width, height);
            let out = c.toDataURL("image/png");
            if (!B.safeLogo(out)) {
              // Too big as PNG (a photo): JPEG on white is much smaller.
              g.globalCompositeOperation = "destination-over";
              g.fillStyle = "#fff";
              g.fillRect(0, 0, width, height);
              out = c.toDataURL("image/jpeg", 0.85);
            }
            if (B.safeLogo(out)) return resolve(out);
          }
          reject(new Error("too big"));
        } catch (e) {
          reject(e);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("unreadable"));
      };
      img.src = url;
    });
  }

  /* A logo handed over by mwakete.com (any size up to ~1.5 MB): checked, then shrunk like a chosen file. */
  async function fitDataUrl(dataUrl) {
    const m =
      /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
        String(dataUrl),
      );
    if (!m || dataUrl.length > 2300000) throw new Error("not a usable logo");
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return shrink(new Blob([bytes], { type: "image/" + m[1] }));
  }

  async function chooseFile(file) {
    const v = B.validateFile(file);
    if (!v.ok) return toast(v.error);
    try {
      const logo = await shrink(file);
      await POSDB.put("settings", { key: "businessLogo", value: logo });
      await load();
      if (window.BrandSyncUI) await BrandSyncUI.touch("logo");
      toast("Logo saved.");
    } catch (e) {
      toast("We could not use that picture. Try a different one.");
    }
  }

  async function removeLogo() {
    await POSDB.remove("settings", "businessLogo");
    await load();
    if (window.BrandSyncUI) await BrandSyncUI.touch("logo");
    toast("Logo removed.");
  }

  function init() {
    // Show the cached copy straight away, before the database is ready.
    current = readCache();
    paintAll();
    const input = document.getElementById("logoFile");
    if (input)
      input.addEventListener("change", async () => {
        const f = input.files && input.files[0];
        input.value = "";
        if (f) await chooseFile(f);
      });
    const rm = document.getElementById("logoRemove");
    if (rm) rm.addEventListener("click", removeLogo);
    const brand = document.querySelector(".topbar .brand");
    if (brand)
      brand.addEventListener("click", (e) => {
        e.preventDefault();
        if (!current.name) askName();
      });
  }

  /* "Add your business name" in the header: opens the box in Business setup. */
  function askName() {
    document.querySelector('.tab[data-view="setup"]')?.click();
    const box = document.querySelector('#settingsForm [name="businessName"]');
    if (!box) return;
    box.scrollIntoView({ block: "center" });
    box.focus({ preventScroll: true });
  }

  return { init, render, load, decorateReceipt, paintMark, fitDataUrl };
})();
window.BrandUI = BrandUI;
BrandUI.init();
