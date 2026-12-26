/* Receipt printer: sends receipts straight to a thermal printer (ESC/POS) over Bluetooth, USB or a serial port.
 * No driver, no library, nothing leaves the device. Works where the browser allows it: Chrome and Edge on Android,
 * Windows, Mac and Chromebook. iPhone and iPad browsers do not allow it; there the normal Print stays.
 * PrinterCore is pure (unit-tested in Node). */
const PrinterCore = (() => {
  // Bluetooth services used by common receipt printers. A page may only open services it names beforehand.
  const BLE_SERVICES = [
    "000018f0-0000-1000-8000-00805f9b34fb",
    "0000ff00-0000-1000-8000-00805f9b34fb",
    "0000ffe0-0000-1000-8000-00805f9b34fb",
    "0000fee7-0000-1000-8000-00805f9b34fb",
    "0000ae30-0000-1000-8000-00805f9b34fb",
    "49535343-fe7d-4ae5-8fa9-9fafd205e455",
    "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  ];
  const ascii = (s) =>
    String(s == null ? "" : s)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/\u00d7/g, "x")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "") // a letter with an accent prints without it
      .replace(/[^\x20-\x7e]/g, "?");

  /* The receipt text (32 columns) as printer bytes: reset, first line bold, the rest plain, feed, cut.
   * Control characters in the text are replaced, so a product name can never send a printer command. */
  function escpos(text) {
    const out = [0x1b, 0x40]; // reset
    const put = (s) => {
      for (const c of s) out.push(c.charCodeAt(0));
      out.push(0x0a);
    };
    String(text || "")
      .split("\n")
      .slice(0, 400)
      .forEach((line, i) => {
        if (i === 0) out.push(0x1b, 0x45, 1); // bold on
        put(ascii(line));
        if (i === 0) out.push(0x1b, 0x45, 0);
      });
    out.push(0x1b, 0x64, 4); // feed 4 lines
    out.push(0x1d, 0x56, 1); // cut; printers without a cutter ignore it
    return Uint8Array.from(out);
  }
  function chunks(bytes, size) {
    const out = [];
    for (let i = 0; i < bytes.length; i += size)
      out.push(bytes.slice(i, i + size));
    return out;
  }
  return { BLE_SERVICES, ascii, escpos, chunks };
})();

const PrinterUI = (() => {
  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const KINDS = {
    bluetooth: "Bluetooth",
    usb: "USB",
    serial: "Serial / paired Bluetooth",
  };
  let open = null; // { kind, name, send(bytes) } while connected
  let queue = Promise.resolve(); // one receipt at a time

  const supported = (kind) =>
    typeof navigator !== "undefined" && !!navigator[kind];
  const saved = async () =>
    (await POSDB.get("settings", "receiptPrinter"))?.value || null;

  async function bluetooth(device) {
    const server = await device.gatt.connect();
    for (const service of await server.getPrimaryServices())
      for (const c of await service.getCharacteristics()) {
        const quick = c.properties.writeWithoutResponse;
        if (!quick && !c.properties.write) continue;
        device.addEventListener("gattserverdisconnected", () => (open = null), {
          once: true,
        });
        return {
          kind: "bluetooth",
          name: device.name || "Bluetooth printer",
          async send(bytes) {
            // Small pieces: a cheap printer drops what does not fit its buffer.
            for (const part of PrinterCore.chunks(bytes, quick ? 100 : 180)) {
              if (quick) {
                await c.writeValueWithoutResponse(part);
                await wait(20);
              } else await c.writeValueWithResponse(part);
            }
          },
        };
      }
    throw new Error("That Bluetooth device does not take receipts.");
  }
  async function usb(device) {
    await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
    for (const i of device.configuration.interfaces) {
      const alt = i.alternates.find((a) => a.interfaceClass === 7);
      const out =
        alt &&
        alt.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
      if (!out) continue;
      await device.claimInterface(i.interfaceNumber);
      return {
        kind: "usb",
        name: device.productName || "USB printer",
        async send(bytes) {
          const r = await device.transferOut(out.endpointNumber, bytes);
          if (r.status !== "ok")
            throw new Error("The printer did not take the receipt.");
        },
      };
    }
    throw new Error("That USB device is not a receipt printer.");
  }
  async function serial(port) {
    if (!port.writable) await port.open({ baudRate: 9600 });
    return {
      kind: "serial",
      name: "Serial printer",
      async send(bytes) {
        const w = port.writable.getWriter();
        try {
          await w.write(bytes);
        } finally {
          w.releaseLock();
        }
      },
    };
  }
  const OPEN = { bluetooth, usb, serial };

  // Shows the browser's own list of devices. Must follow a tap.
  const choose = {
    bluetooth: () =>
      navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: PrinterCore.BLE_SERVICES,
      }),
    usb: () => navigator.usb.requestDevice({ filters: [{ classCode: 7 }] }),
    serial: () => navigator.serial.requestPort(),
  };
  // Devices the person already allowed: no question asked.
  async function known(p) {
    if (!p || !supported(p.kind)) return null;
    const api = navigator[p.kind];
    const list =
      p.kind === "serial"
        ? await api.getPorts()
        : api.getDevices
          ? await api.getDevices()
          : [];
    return (
      list.find(
        (d) => p.kind === "serial" || (d.name || d.productName) === p.name,
      ) || null
    );
  }

  async function connect(kind) {
    open = await OPEN[kind](await choose[kind]());
    await POSDB.put("settings", {
      key: "receiptPrinter",
      value: { kind: open.kind, name: open.name },
    });
  }
  /* Prints the text. tapped = a person just pressed a button, so the device list may be shown. */
  function print(text, tapped) {
    const job = queue.then(async () => {
      const p = await saved();
      if (!p) return false;
      if (!open) {
        const d = await known(p);
        if (d) open = await OPEN[p.kind](d);
        else if (tapped) await connect(p.kind);
        else
          throw new Error("Tap Print once to reconnect the receipt printer.");
      }
      try {
        await open.send(PrinterCore.escpos(text));
      } catch (e) {
        open = null; // switched off or out of range: connect again next time
        throw e;
      }
      return true;
    });
    queue = job.catch(() => {});
    return job;
  }

  /* The Print button on a receipt. */
  async function onPrint(text) {
    try {
      if (await print(text, true)) return;
    } catch (e) {
      if (e && e.name === "NotFoundError") return; // the person closed the list
      toast(
        "The receipt printer could not be reached. Check that it is on, then tap Print again.",
      );
      return;
    }
    window.print();
  }
  /* After a sale, when the shop asked for it. Never stops the sale. */
  async function afterSale(text) {
    if (!(await POSDB.get("settings", "receiptAuto"))?.value) return;
    print(text, false).catch((e) => toast(e.message));
  }

  async function render() {
    if (!$("printerState")) return;
    const p = await saved();
    const any = Object.keys(KINDS).some(supported);
    $("printerState").textContent = p
      ? p.name + " (" + KINDS[p.kind] + ")"
      : any
        ? "None. Receipts use the browser's Print."
        : "This browser cannot print directly to a receipt printer. Use Chrome on Android or a computer, or the browser's Print.";
    for (const b of document.querySelectorAll("[data-printer]"))
      b.hidden = !supported(b.dataset.printer);
    $("printerSet").classList.toggle("hidden", !p);
    $("printerAuto").checked = !!(await POSDB.get("settings", "receiptAuto"))
      ?.value;
  }
  function init() {
    if (!$("printerState")) return;
    for (const b of document.querySelectorAll("[data-printer]"))
      b.addEventListener("click", async () => {
        try {
          await connect(b.dataset.printer);
          toast("Printer connected. Print a test page to check it.");
        } catch (e) {
          if (e.name !== "NotFoundError")
            toast(e.message || "Could not connect to that printer.");
        }
        await render();
      });
    $("printerTest").addEventListener("click", () =>
      onPrint(
        "Mwakete POS\nTest page\n--------------------------------\nIf you can read this, receipts\nwill print here.",
      ),
    );
    $("printerForget").addEventListener("click", async () => {
      open = null;
      await POSDB.remove("settings", "receiptPrinter");
      await POSDB.remove("settings", "receiptAuto");
      await render();
    });
    $("printerAuto").addEventListener("change", (e) =>
      POSDB.put("settings", { key: "receiptAuto", value: e.target.checked }),
    );
    return render();
  }
  return { init, onPrint, afterSale };
})();
if (typeof window !== "undefined") window.PrinterUI = PrinterUI;
if (typeof module !== "undefined") module.exports = PrinterCore;
