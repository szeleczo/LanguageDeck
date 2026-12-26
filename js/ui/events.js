import { fileInput } from "./elements.js";
import { showToast } from "./controls.js";
import { APP_BUILD } from "../config.js";
export { forceAppUpdate, updateImportControls };

function updateImportControls() {
  fileInput.accept = ".csv,text/csv";
}
async function forceAppUpdate() {
  try {
    showToast("Refreshing app cache…", 2000);
    if ("serviceWorker" in navigator) {
      const regs = (await navigator.serviceWorker.getRegistrations()).filter(r => r.scope === new URL("./", location.href).href);
      await Promise.all(regs.map(reg => reg.unregister()));
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith("languagedeck-")).map(k => caches.delete(k)));
    }
  } catch (err) {
    console.log("Force update cleanup skipped:", err);
  }
  const cleanUrl = location.pathname + "?v=" + encodeURIComponent(APP_BUILD) + location.hash;
  location.replace(cleanUrl);
}
