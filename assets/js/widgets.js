const Widgets = (() => {
  "use strict";

  const KEY = "pomoraWidgets";
  const PHONE = window.matchMedia("(max-width: 640px)");
  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)");
  const EDGE = 12;
  const IN_MS = 180;

  const registry = new Map();
  let store = {};

  function readStore() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "null");
      store = raw && typeof raw === "object" ? raw : {};
    } catch (error) {
      store = {};
    }
  }

  function writeStore() {
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
    } catch (error) {
      /* A memory, not content: losing it costs a position, never work. */
    }
  }

  function num(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function viewport() {
    return {
      w: window.innerWidth,
      h: window.innerHeight,
    };
  }

  function clampRect(rect, config) {
    const view = viewport();
    const w = Math.min(
      Math.max(num(rect.w, config.defaultRect.w), config.minW),
      Math.max(config.minW, view.w - EDGE * 2),
    );
    const h = Math.min(
      Math.max(num(rect.h, config.defaultRect.h), config.minH),
      Math.max(config.minH, view.h - EDGE * 2),
    );
    const maxX = Math.max(EDGE, view.w - w - EDGE);
    const maxY = Math.max(EDGE, view.h - h - EDGE);
    return {
      x: Math.min(Math.max(num(rect.x, EDGE), EDGE), maxX),
      y: Math.min(Math.max(num(rect.y, EDGE), EDGE), maxY),
      w,
      h,
    };
  }

  function defaultRect(config) {
    const view = viewport();
    const base = config.defaultRect;
    /* Lower right of the clock, deliberately left of the tools column so the
       first appearance never covers the thing it was opened from. When the
       column is stacked under the clock instead of docked beside it, the lower
       right belongs to the buttons — the window opens at the top right, where
       nothing is waiting to be pressed. */
    const column = document.getElementById("studyTools");
    const docked = Boolean(
      column &&
        column.getClientRects().length &&
        getComputedStyle(column).position === "fixed",
    );
    const columnWidth = docked ? column.getBoundingClientRect().width + 24 : 0;
    return clampRect(
      {
        w: base.w,
        h: base.h,
        x: view.w - columnWidth - base.w - 32,
        y: docked ? view.h - base.h - 48 : EDGE + 8,
      },
      config,
    );
  }

  function paintRect(entry, rect) {
    const { el } = entry;
    el.style.left = `${rect.x}px`;
    el.style.top = `${rect.y}px`;
    el.style.width = `${rect.w}px`;
    el.style.height = `${rect.h}px`;
  }

  function currentRect(entry) {
    const saved = store[entry.id] || {};
    return clampRect(
      {
        x: num(saved.x, defaultRect(entry.config).x),
        y: num(saved.y, defaultRect(entry.config).y),
        w: num(saved.w, entry.config.defaultRect.w),
        h: num(saved.h, entry.config.defaultRect.h),
      },
      entry.config,
    );
  }

  function remember(entry, rect) {
    const next = { ...store[entry.id], ...rect, open: true };
    store[entry.id] = next;
    writeStore();
  }

  function paintSheet(entry) {
    const sheet = PHONE.matches;
    entry.el.classList.toggle("is-sheet", sheet);
    if (sheet) {
      if (entry.config.arrange) entry.config.arrange.open = false;
      entry.el.style.left = "";
      entry.el.style.top = "";
      entry.el.style.width = "";
      entry.el.style.height = "";
      return;
    }
    paintRect(entry, currentRect(entry));
  }

  function open(id, options) {
    const entry = registry.get(id);
    if (!entry) return false;
    const opts = options || {};
    entry.el.hidden = false;
    paintSheet(entry);
    entry.el.classList.remove("is-entering");
    if (!REDUCED.matches) {
      /* Reading the box discards the removed class before it goes back on, so
         close-and-reopen inside one frame still animates. */
      void entry.el.offsetWidth;
      entry.el.classList.add("is-entering");
      window.setTimeout(() => entry.el.classList.remove("is-entering"), IN_MS + 80);
    }
    store[id] = { ...store[id], open: true };
    writeStore();
    if (typeof entry.config.onOpen === "function") entry.config.onOpen(opts);
    return true;
  }

  function close(id) {
    const entry = registry.get(id);
    if (!entry || entry.el.hidden) return false;
    if (typeof entry.config.onClose === "function") entry.config.onClose();
    entry.el.classList.remove("is-entering");
    entry.el.hidden = true;
    store[id] = { ...store[id], open: false };
    writeStore();
    return true;
  }

  function isOpen(id) {
    const entry = registry.get(id);
    return Boolean(entry && !entry.el.hidden);
  }

  function toggle(id, options) {
    return isOpen(id) ? (close(id), false) : open(id, options);
  }


  const drags = new WeakMap();

  function onPointerMove(event) {
    const drag = drags.get(event.target) || active;
    if (!drag) return;
    if (drag.kind === "move") {
      const rect = {
        ...drag.start,
        x: drag.start.x + (event.clientX - drag.x),
        y: drag.start.y + (event.clientY - drag.y),
      };
      const clamped = clampRect(rect, drag.entry.config);
      paintRect(drag.entry, clamped);
      drag.rect = clamped;
      return;
    }
    const rect = {
      ...drag.start,
      w: drag.start.w + (event.clientX - drag.x),
      h: drag.start.h + (event.clientY - drag.y),
    };
    const clamped = clampRect(rect, drag.entry.config);
    paintRect(drag.entry, clamped);
    drag.rect = clamped;
  }

  let active = null;

  function endDrag() {
    if (!active) return;
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerup", endDrag);
    document.removeEventListener("pointercancel", endDrag);
    document.body.classList.remove("is-widget-dragging");
    if (active.rect) remember(active.entry, active.rect);
    active = null;
  }

  function startDrag(event, entry, kind) {
    if (PHONE.matches) return;
    if (event.button !== undefined && event.button !== 0) return;
    const rect = entry.el.getBoundingClientRect();
    const start = currentRect(entry);
    active = {
      entry,
      kind,
      x: event.clientX,
      y: event.clientY,
      start: {
        x: start.x,
        y: start.y,
        w: kind === "resize" ? start.w : rect.width,
        h: kind === "resize" ? start.h : rect.height,
      },
    };
    drags.set(event.target, active);
    document.body.classList.add("is-widget-dragging");
    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", endDrag);
    document.addEventListener("pointercancel", endDrag);
    event.preventDefault();
  }

  function register(config) {
    const el = config.el;
    if (!el || !config.id) return null;
    const entry = {
      id: config.id,
      el,
      config: {
        minW: 260,
        minH: 180,
        defaultRect: { w: 360, h: 280 },
        ...config,
      },
    };
    registry.set(config.id, entry);

    if (config.handle) {
      config.handle.addEventListener("pointerdown", (event) => {
        /* A press on a button in the header is a click, not the start of a
           drag: the widget must not swallow its own close button. */
        if (event.target.closest("button, a, input, select, textarea, details")) return;
        startDrag(event, entry, "move");
      });
    }
    if (config.grip) {
      config.grip.addEventListener("pointerdown", (event) =>
        startDrag(event, entry, "resize"),
      );
    }
    config.arrange?.querySelectorAll("button[data-axis][data-step]").forEach((button) => {
      button.addEventListener("click", () => {
        if (PHONE.matches) return;
        const rect = currentRect(entry);
        const { axis, step } = button.dataset;
        rect[axis] += Number(step) * 32;
        const next = clampRect(rect, entry.config);
        paintRect(entry, next);
        remember(entry, next);
      });
    });

    if (typeof PHONE.addEventListener === "function") {
      PHONE.addEventListener("change", () => {
        if (!el.hidden) paintSheet(entry);
      });
    }

    el.hidden = true;
    return entry;
  }

  readStore();

  return {
    register,
    open,
    close,
    toggle,
    isOpen,
    /** Re-clamps every open widget — called on resize, where a saved rect can
     *  be outside the new viewport. */
    refresh() {
      registry.forEach((entry) => {
        if (!entry.el.hidden) paintSheet(entry);
      });
    },
    restore(id) {
      if (store[id] && store[id].open) return open(id);
      return false;
    },
    rect(id) {
      const entry = registry.get(id);
      return entry ? currentRect(entry) : null;
    },
    isSheet() {
      return PHONE.matches;
    },
    forget(id) {
      if (id) delete store[id];
      else store = {};
      writeStore();
    },
  };
})();

if (typeof window !== "undefined") {
  window.Widgets = Widgets;
  window.addEventListener("resize", () => Widgets.refresh());
}
