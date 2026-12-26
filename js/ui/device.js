import { activeElementIsTextInput } from "../engine/recall.js";
import { runtime } from "../core/state.js";
export { lockPortraitOrientation, updateVh };

function lockPortraitOrientation() {
  try {
    if (screen && screen.orientation && typeof screen.orientation.lock === "function") {
      const result = screen.orientation.lock("portrait-primary");
      if (result && typeof result.catch === "function") {
        result.catch(() => {
          try {
            screen.orientation.lock("portrait").catch(() => {});
          } catch (_) {}
        });
      }
    }
  } catch (_) {/* ignore — best-effort only */}
}
function updateVh() {
  const vv = window.visualViewport;
  const visibleH = vv ? vv.height : window.innerHeight;
  const candidateH = Math.max(window.innerHeight || 0, visibleH || 0);
  const inputFocused = activeElementIsTextInput();
  const keyboardOpen = inputFocused && runtime.stableViewportHeight - visibleH > 140;
  if (!keyboardOpen) runtime.stableViewportHeight = candidateH;
  document.documentElement.classList.toggle("keyboard-open", !!keyboardOpen);
  document.documentElement.style.setProperty("--vh", (keyboardOpen ? runtime.stableViewportHeight : window.innerHeight) + "px");
  const appbarEl = document.querySelector(".appbar");
  if (appbarEl) {
    document.documentElement.style.setProperty("--appbar-h", Math.ceil(appbarEl.getBoundingClientRect().height || 48) + "px");
  }
}
