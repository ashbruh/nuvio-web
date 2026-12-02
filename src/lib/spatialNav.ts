/**
 * Arrow-key / TV-remote navigation. Moves focus to the nearest focusable
 * element in the pressed direction, so the whole app works without a mouse
 * on smart-TV browsers, game consoles and keyboards. Components that need the
 * arrows themselves (the player, sliders, text fields) call preventDefault.
 */

const FOCUSABLE =
  'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"]), input:not([type="hidden"]):not([disabled]), select, textarea';

type Dir = "left" | "right" | "up" | "down";

const KEY_DIR: Record<string, Dir> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down"
};

// Back buttons on TV remotes: webOS (461), Tizen (10009), plus Escape/BrowserBack.
const BACK_KEYS = new Set(["Escape", "BrowserBack", "GoBack"]);
const BACK_CODES = new Set([461, 10009]);

function visible(el: HTMLElement) {
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  const style = getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none" && !el.closest("[inert],[aria-hidden='true']");
}

function scopeRoot(): ParentNode {
  // A dialog traps navigation inside itself.
  const dialogs = document.querySelectorAll<HTMLElement>("[data-nav-scope]");
  return dialogs.length ? dialogs[dialogs.length - 1] : document;
}

function candidates(): HTMLElement[] {
  return Array.from(scopeRoot().querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute("data-nav-skip") && visible(el)
  );
}

function score(from: DOMRect, to: DOMRect, dir: Dir) {
  const fx = from.left + from.width / 2;
  const fy = from.top + from.height / 2;
  const tx = to.left + to.width / 2;
  const ty = to.top + to.height / 2;
  let primary: number;
  let secondary: number;
  switch (dir) {
    case "right":
      primary = to.left - from.right;
      secondary = Math.abs(ty - fy);
      if (tx <= fx + 1) return Infinity;
      break;
    case "left":
      primary = from.left - to.right;
      secondary = Math.abs(ty - fy);
      if (tx >= fx - 1) return Infinity;
      break;
    case "down":
      primary = to.top - from.bottom;
      secondary = Math.abs(tx - fx);
      if (ty <= fy + 1) return Infinity;
      break;
    case "up":
      primary = from.top - to.bottom;
      secondary = Math.abs(tx - fx);
      if (ty >= fy - 1) return Infinity;
      break;
  }
  // Prefer elements that overlap on the cross axis (same row / column).
  const overlaps =
    dir === "left" || dir === "right"
      ? to.bottom > from.top && to.top < from.bottom
      : to.right > from.left && to.left < from.right;
  return Math.max(primary, -from.height) + secondary * (overlaps ? 0.5 : 2.5) + (overlaps ? 0 : 400);
}

export function moveFocus(dir: Dir): boolean {
  const current = document.activeElement as HTMLElement | null;
  const list = candidates();
  if (!list.length) return false;
  if (!current || current === document.body || !list.includes(current)) {
    const first = list.find((el) => el.closest("main")) || list[0];
    first.focus({ preventScroll: false });
    return true;
  }
  const from = current.getBoundingClientRect();
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of list) {
    if (el === current) continue;
    const s = score(from, el.getBoundingClientRect(), dir);
    if (s < bestScore) {
      bestScore = s;
      best = el;
    }
  }
  if (!best) return false;
  best.focus({ preventScroll: true });
  best.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  return true;
}

function typingInto(el: Element | null) {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    return !["checkbox", "radio", "button", "submit", "range"].includes(el.type);
  }
  return (el as HTMLElement).isContentEditable;
}

export function installSpatialNav(onBack: () => void) {
  const handler = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const active = document.activeElement;
    if (BACK_KEYS.has(event.key) || BACK_CODES.has(event.keyCode)) {
      if (typingInto(active) && event.key === "Escape") {
        (active as HTMLElement).blur();
        event.preventDefault();
        return;
      }
      if (document.querySelector("[data-nav-scope]")) return; // dialogs close themselves
      event.preventDefault();
      onBack();
      return;
    }
    const dir = KEY_DIR[event.key];
    if (!dir) return;
    if (typingInto(active)) {
      const input = active as HTMLInputElement;
      // Let the caret move inside text; leave the field only at its edges.
      if (dir === "left" && (input.selectionStart ?? 0) > 0) return;
      if (dir === "right" && (input.selectionEnd ?? 0) < (input.value?.length ?? 0)) return;
    }
    if (active instanceof HTMLInputElement && active.type === "range" && (dir === "left" || dir === "right")) return;
    if (moveFocus(dir)) {
      event.preventDefault();
      document.documentElement.dataset.input = "keys";
    }
  };
  const pointer = () => {
    document.documentElement.dataset.input = "pointer";
  };
  window.addEventListener("keydown", handler);
  window.addEventListener("pointerdown", pointer, { passive: true });
  return () => {
    window.removeEventListener("keydown", handler);
    window.removeEventListener("pointerdown", pointer);
  };
}
