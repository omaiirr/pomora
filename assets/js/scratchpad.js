/**
 * Study notes — one plain-text document that survives the timer (F6, 2.3).
 *
 * The text is the product; the window around it is the widget layer's job
 * (`widgets.js`), and this file only registers the notes widget and binds its
 * field. Its whole value is that it cannot lose typing, so the flush points
 * matter more than the UI: a 300 ms debounce, plus an immediate save on blur, on
 * `visibilitychange` → hidden and on `pagehide`. A browser killed inside the
 * debounce loses at most the last fraction of a second.
 *
 * When storage refuses (quota, private mode) the text stays in the textarea and
 * the last saved copy stays in storage — the plan's D14 rule: never truncate,
 * never silently drop. Clear is disabled while there is unsaved text, because
 * the only thing worse than failing to save is offering to delete what did not
 * save.
 *
 * Kept separate from the CSV/ICS schemas: notes are not sessions, and coupling
 * them would make every export change a migration.
 */
const Scratchpad = (() => {
  "use strict";

  const KEY = "studyScratchpad";
  const WIDGET_ID = "notes";
  const DEBOUNCE_MS = 300;
  const COUNTER_AFTER = 15_000;
  const SOFT_CEILING = 20_000;

  let els = {};
  let hooks = {};
  let saveTimer = null;
  let saved = null;
  let unsaved = false;
  let started = false;
  let registered = false;
  /* Other views of the same text. Listeners are how a second view stays one
     document instead of two notebooks that drift. */
  const listeners = [];

  function el(id) {
    return document.getElementById(id);
  }

  function read() {
    try {
      return localStorage.getItem(KEY) || "";
    } catch {
      return null;
    }
  }

  function paintCount() {
    if (!els.count || !els.textarea) return;
    const length = els.textarea.value.length;
    els.count.hidden = length < COUNTER_AFTER;
    els.count.textContent =
      length >= SOFT_CEILING
        ? `${length.toLocaleString("en-GB")} characters — notes are getting long, export a copy`
        : `${length.toLocaleString("en-GB")} characters`;
    if (els.clearBtn) els.clearBtn.disabled = length === 0 || unsaved;
    if (els.confirmClear) els.confirmClear.disabled = length === 0 || unsaved;
  }

  function showNotice(message) {
    if (!els.notice) return;
    els.notice.textContent = message;
    els.notice.hidden = !message;
  }

  function snapshot() {
    return {
      value: els.textarea ? els.textarea.value : (saved || ""),
      notice: els.notice && !els.notice.hidden ? els.notice.textContent : "",
      unsaved,
    };
  }

  function emit() {
    const payload = snapshot();
    listeners.forEach((listener) => {
      try {
        listener(payload);
      } catch (error) {
        /* A broken mirror must not cost the text. */
      }
    });
  }

  function warnUnsaved(event) {
    if (flush()) return;
    event.preventDefault();
    event.returnValue = "";
  }

  function flush() {
    if (!els.textarea) return;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const value = els.textarea.value;
    if (saved === null && !unsaved) return false;
    if (value === saved) {
      unsaved = false;
      window.removeEventListener("beforeunload", warnUnsaved);
      showNotice("");
      paintCount();
      emit();
      return true;
    }
    try {
      if (saved === null) {
        const stored = localStorage.getItem(KEY) || "";
        if (stored && stored !== value) throw new Error("Previous notes could not be loaded");
      }
      localStorage.setItem(KEY, value);
      saved = value;
      unsaved = false;
      window.removeEventListener("beforeunload", warnUnsaved);
      showNotice("");
      paintCount();
      if (typeof hooks.onChange === "function") hooks.onChange(value);
      emit();
      return true;
    } catch (error) {
      /* Keep the text where the user can still see it and export it. */
      unsaved = true;
      window.addEventListener("beforeunload", warnUnsaved);
      showNotice(
        "Notes couldn't be saved. Export your draft to keep a copy.",
      );
      paintCount();
      emit();
      return false;
    }
  }

  function scheduleSave() {
    unsaved = true;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flush();
    }, DEBOUNCE_MS);
    paintCount();
  }

  function exportNotes() {
    if (!els.textarea) return "";
    const text = els.textarea.value;
    if (!text.trim()) return "";
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(
      now.getDate(),
    ).padStart(2, "0")}`;
    const fileName = `pomora-notes-${stamp}.txt`;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return fileName;
  }

  function showClearConfirmation(show, returnFocus = false) {
    if (!els.confirm || !els.actions) return;
    els.confirm.hidden = !show;
    els.actions.hidden = show;
    if (show) els.cancelClear?.focus();
    else if (returnFocus) els.clearBtn?.focus();
  }

  function clear() {
    if (!els.textarea || unsaved) return;
    try {
      localStorage.removeItem(KEY);
    } catch (error) {
      showNotice("Notes couldn’t be cleared. Your text is still here.");
      emit();
      return;
    }
    els.textarea.value = "";
    saved = "";
    showClearConfirmation(false);
    showNotice("");
    paintCount();
    if (typeof hooks.onChange === "function") hooks.onChange("");
    emit();
    els.textarea.focus({ preventScroll: true });
  }

  /** Both triggers report the same open state — two buttons that disagree
   *  about what is on screen are worse than one. */
  function paintTriggers(expanded) {
    (els.triggers || []).forEach((button) =>
      button.setAttribute("aria-expanded", expanded ? "true" : "false"),
    );
  }

  function open(options) {
    const opts = options || {};
    if (!registered) return false;
    Widgets.open(WIDGET_ID, opts);
    paintTriggers(true);
    if (opts.focus) {
      const target = el("notesScratchpadView")?.hidden ? el("savedNotesToggle") : els.textarea;
      target?.focus({ preventScroll: true });
    }
    return true;
  }

  function close(options) {
    const opts = options || {};
    if (!registered || !Widgets.isOpen(WIDGET_ID)) return false;
    flush();
    showClearConfirmation(false);
    if (els.arrange) els.arrange.open = false;
    Widgets.close(WIDGET_ID);
    paintTriggers(false);
    if (opts.returnFocus) {
      const back = els.lastTrigger || (els.triggers && els.triggers[0]);
      if (back) back.focus({ preventScroll: true });
    }
    return true;
  }

  function wire() {
    if (!els.textarea || started) return;
    started = true;

    els.textarea.addEventListener("input", scheduleSave);
    els.textarea.addEventListener("blur", flush);
    /* Escape closes the widget and gives focus back to the column's trigger:
       a floating window that survives the dismiss key is a window a keyboard
       user cannot get out of. Tab already leaves the field naturally — there is
       no focus trap here. */
    els.widget?.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      /* The widget is the topmost surface, so this key is spent here: without
         these, the same press would also reach the tray's Escape handler once
         the widget is gone, and fold the column behind it (2.7). */
      event.preventDefault();
      event.stopPropagation();
      if (els.confirm && !els.confirm.closest("[hidden]")) showClearConfirmation(false, true);
      else if (els.arrange?.open) {
        els.arrange.open = false;
        els.arrange.querySelector("summary")?.focus({ preventScroll: true });
      } else close({ returnFocus: true });
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) flush();
    });
    window.addEventListener("pagehide", flush);

    if (els.closeBtn) {
      els.closeBtn.addEventListener("click", () =>
        close({ returnFocus: true }),
      );
    }
    els.exportBtn?.addEventListener("click", exportNotes);
    els.clearBtn?.addEventListener("click", () => showClearConfirmation(true));
    els.confirmClear?.addEventListener("click", clear);
    els.cancelClear?.addEventListener("click", () => showClearConfirmation(false, true));

  }

  function init(options) {
    hooks = options || {};
    els = {
      widget: el("notesWidget"),
      head: el("notesWidgetHead"),
      grip: el("notesWidgetGrip"),
      arrange: el("notesArrange"),
      textarea: el("scratchpadText"),
      count: el("scratchpadCount"),
      notice: el("scratchpadNotice"),
      exportBtn: el("scratchpadExportBtn"),
      clearBtn: el("scratchpadClearBtn"),
      actions: el("notesActions"),
      confirm: el("notesConfirm"),
      confirmClear: el("notesConfirmClear"),
      cancelClear: el("notesCancelClear"),
      closeBtn: el("notesCloseBtn"),
      triggers: ["studyNotesBtn"].map(el).filter(Boolean),
      lastTrigger: null,
    };

    saved = read();
    if (els.textarea) els.textarea.value = saved || "";
    if (saved === null) showNotice("Saved notes could not be loaded. Check browser storage.");
    unsaved = false;
    paintCount();

    if (els.widget && typeof Widgets !== "undefined") {
      Widgets.register({
        id: WIDGET_ID,
        el: els.widget,
        handle: els.head,
        grip: els.grip,
        arrange: els.arrange,
        defaultRect: { w: 286, h: 230 },
        minW: 260,
        minH: 170,
        onClose: flush,
      });
      registered = true;
    }

    wire();
    (els.triggers || []).forEach((trigger) => {
      trigger.addEventListener("click", () => {
        els.lastTrigger = trigger;
        if (Widgets.isOpen(WIDGET_ID)) close({ returnFocus: true });
        else open({ focus: true });
      });
    });

    /* Reopen where it was left if it was open at reload; the widget layer keeps
       that fact, so this only asks. A first visit opens nothing: the column's
       Notes trigger is how the widget is discovered. */
    if (registered && Widgets.restore(WIDGET_ID)) paintTriggers(true);
    paintCount();
    emit();
    return this;
  }

  return {
    init,
    KEY,
    WIDGET_ID,
    open,
    close,
    isOpen() {
      return registered && Widgets.isOpen(WIDGET_ID);
    },
    toggle() {
      return this.isOpen() ? (close(), false) : (open({ focus: true }), true);
    },
    flush,
    /** A second view writing into the one document: saved through the same
     *  debounce, so neither view can overwrite the other's text. */
    setText(value) {
      if (!els.textarea) return;
      const next = String(value === null || value === undefined ? "" : value);
      if (els.textarea.value === next) return;
      els.textarea.value = next;
      unsaved = true;
      scheduleSave();
      paintCount();
      emit();
    },
    snapshot,
    subscribe(listener) {
      if (typeof listener !== "function") return () => {};
      listeners.push(listener);
      listener(snapshot());
      return () => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      };
    },
    text() {
      return els.textarea ? els.textarea.value : saved;
    },
    hasUnsaved() {
      return unsaved;
    },
    exportNotes,
    clear,
    COUNTER_AFTER,
    SOFT_CEILING,
  };
})();

if (typeof window !== "undefined") window.Scratchpad = Scratchpad;
