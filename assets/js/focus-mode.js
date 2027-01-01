/**
 * Focus mode — keyboard shortcuts and distraction-free (DF) mode.
 * Study tools release R2, feature F3 (2026-pomora-study-tools.md §F3).
 *
 * This module owns the parts that do not belong to the timer: the keyboard
 * guard, the DF state and its storage, the chrome it hides, and the auto-hide
 * idle timer. Everything the actions *do* is passed in from timer.js as hooks,
 * so nothing here reaches into the timer's internals — `Space` clicks the same
 * Start button a finger would, and `R` clicks the same Reset button, which is
 * why a future confirmation on reset is inherited rather than duplicated.
 *
 * Shape follows the other new modules (stats-metrics.js): one top-level const
 * with a small exported API, no bundler, no ES module.
 */
const FocusMode = (() => {
  "use strict";

  const DF_KEY = "pomoraDf";
  const SHORTCUT_KEY = "pomoraShortcuts";
  const DEFAULT_BINDINGS = { space: "Space", reset: "r", df: "d", notes: "n", tools: "t" };
  const SHORTCUT_TOGGLES = {
    space: "scSpaceToggle", reset: "scResetToggle", df: "scDfToggle",
    notes: "scNotesToggle", tools: "scToolsToggle",
  };
  const SHORTCUT_HOOKS = {
    space: "onStartPause", reset: "onReset", notes: "onToggleNotes", tools: "onToggleTools",
  };

  /* Bounds are the plan's (D17): a stale or hand-edited value can never
     produce a 0-second or 10-minute hide. 0/absent/garbage is not "off", it is
     "unset", and an unset interval is the 10 s default. */
  const AUTO_HIDE_MIN = 3;
  const AUTO_HIDE_MAX = 60;
  const AUTO_HIDE_DEFAULT = 10;

  /* Auto-hide is desktop-only (§7.4): on a phone the controls vanishing under
     a thumb is hostile, and there is no idle pointer to bring them back. */
  const MOBILE_MAX_WIDTH = 768;

  /* The chrome DF removes. Split across both timer sections on purpose: the
     stopwatch row has its own PiP and Reset buttons, and a user who pressed
     `D` from stopwatch mode still needs the way out. */
  const HIDDEN_SELECTORS = [
    ".logo-container",
    "#subjectSelector",
    "#pipBtn",
    "#resetBtn",
    "#swPipBtn",
    "#swResetBtn",
    ".timer-fixed-actions",
    /* The study tools column (2.3). DF is quieter than the column, so the
       column goes — but the notes widget stays: DF is clock, mode strip and
       notes, and the notepad is the one thing a user can still act on there. */
    ".tools",
  ];

  /* A focused button does not count as typing. Only Space defers to the
     browser's native activation, including when the folded tray owns focus. */
  const TYPING = "input, textarea, select, [role='textbox']";

  const ACTIVATABLE = "button, a[href], [role='button'], summary";

  const IDLE_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"];
  const ACTIVITY_THROTTLE_MS = 200;

  let hooks = {};
  let state = { on: false, autoHide: false, autoHideSeconds: AUTO_HIDE_DEFAULT };
  let shortcuts = { space: true, reset: true, df: true, notes: true, tools: true };
  let bindings = DEFAULT_BINDINGS;
  let recording = null;
  let idleTimer = null;
  let lastActivity = 0;
  /* Exactly what we inerted, so exiting DF cannot strip an `inert` that an
     overlay stack or anything else put there. */
  let inerted = [];
  let started = false;

  function el(id) {
    return document.getElementById(id);
  }

  function readJson(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (error) {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      /* Settings, not content: a failed write loses a preference, never work. */
    }
  }

  function loadState() {
    const raw = readJson(DF_KEY);
    state.on = Boolean(raw && raw.on);
    state.autoHide = Boolean(raw && raw.autoHide);
    const seconds = raw ? Number(raw.autoHideSeconds) : NaN;
    state.autoHideSeconds =
      Number.isFinite(seconds) && seconds > 0
        ? Math.min(AUTO_HIDE_MAX, Math.max(AUTO_HIDE_MIN, Math.round(seconds)))
        : AUTO_HIDE_DEFAULT;
  }

  function loadShortcuts() {
    const raw = readJson(SHORTCUT_KEY);
    shortcuts = {
      space: !raw || raw.space !== false,
      reset: !raw || raw.reset !== false,
      df: !raw || raw.df !== false,
      notes: !raw || raw.notes !== false,
      tools: !raw || raw.tools !== false,
    };
    bindings = validBindings(raw?.bindings)
      ? { ...DEFAULT_BINDINGS, ...raw?.bindings }
      : DEFAULT_BINDINGS;
  }

  function validKey(key) {
    return key === "Space" || (typeof key === "string" && key.length === 1 && /^[a-z0-9]$/.test(key));
  }

  function validBindings(saved) {
    if (saved === undefined) return true;
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return false;
    if (!Object.entries(saved).every(([action, key]) =>
      Object.hasOwn(DEFAULT_BINDINGS, action) && validKey(key))) return false;
    const keys = Object.values({ ...DEFAULT_BINDINGS, ...saved });
    return new Set(keys).size === keys.length;
  }

  function saveShortcuts(nextBindings, nextSwitches = shortcuts) {
    const changes = Object.fromEntries(Object.entries(nextBindings)
      .filter(([action, key]) => key !== DEFAULT_BINDINGS[action]));
    const saved = { ...nextSwitches };
    if (Object.keys(changes).length) saved.bindings = changes;
    if (!PomoraStorage.writePreference(SHORTCUT_KEY, JSON.stringify(saved))) return false;
    bindings = nextBindings;
    shortcuts = nextSwitches;
    return true;
  }

  function keyLabel(key) {
    return key === "Space" ? key : key.toUpperCase();
  }

  function keyHint(action) {
    return shortcuts[action] === false ? "" : ` (${keyLabel(bindings[action])})`;
  }


  function hiddenTargets() {
    const found = [];
    HIDDEN_SELECTORS.forEach((selector) => {
      document.querySelectorAll(selector).forEach((node) => found.push(node));
    });
    return found;
  }

  function applyDf(isOn) {
    document.body.classList.toggle("df-mode", isOn);
    document.body.classList.remove("df-idle");

    if (isOn) {
      inerted = [];
      const active = document.activeElement;
      hiddenTargets().forEach((node) => {
        inerted.push({
          node,
          hadInert: node.hasAttribute("inert"),
          hadAriaHidden: node.getAttribute("aria-hidden"),
        });
        node.classList.add("df-hidden");
        node.setAttribute("inert", "");
        node.setAttribute("aria-hidden", "true");
      });
      /* Focus cannot stay on something that just became inert. */
      if (active && active !== document.body && active.closest(".df-hidden")) {
        focusDfToggle();
      }
    } else {
      inerted.forEach((entry) => {
        entry.node.classList.remove("df-hidden");
        if (!entry.hadInert) entry.node.removeAttribute("inert");
        if (entry.hadAriaHidden === null) entry.node.removeAttribute("aria-hidden");
        else entry.node.setAttribute("aria-hidden", entry.hadAriaHidden);
      });
      inerted = [];
    }
  }

  /** Where focus goes when DF changes: the column's row on the way in, the
   *  exit control on the way out or on a reload that restores DF — the column
   *  is hidden then, so its row is not a place focus can land. */
  function visibleDfToggle() {
    const exit = document.getElementById("dfExitBtn");
    if (state.on && exit) return exit;
    const row = document.getElementById("studyFocusBtn");
    if (row) return row;
    const buttons = [...document.querySelectorAll(".df-toggle-btn")];
    return buttons.find((button) => button.offsetParent !== null) || buttons[0] || null;
  }

  function focusDfToggle() {
    const target = visibleDfToggle();
    if (target) target.focus({ preventScroll: true });
  }


  function autoHideActive() {
    return (
      state.on && state.autoHide && window.innerWidth > MOBILE_MAX_WIDTH
    );
  }

  function clearIdleTimer() {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function revealChrome() {
    document.body.classList.remove("df-idle");
  }

  function armIdleTimer() {
    clearIdleTimer();
    if (!autoHideActive()) {
      revealChrome();
      return;
    }
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (autoHideActive()) document.body.classList.add("df-idle");
    }, state.autoHideSeconds * 1000);
  }

  function noteActivity() {
    if (!autoHideActive()) return;
    const now = Date.now();
    const idle = document.body.classList.contains("df-idle");
    if (!idle && now - lastActivity < ACTIVITY_THROTTLE_MS) return;
    lastActivity = now;
    revealChrome();
    armIdleTimer();
  }


  function paintDfButtons() {
    document.querySelectorAll(".df-toggle-btn").forEach((button) => {
      button.classList.toggle("active", state.on);
      button.setAttribute("aria-pressed", state.on ? "true" : "false");
      const label = (state.on ? "Exit" : "Enter") + " distraction-free mode" + keyHint("df");
      button.setAttribute("aria-label", label);
      button.title = label;
    });
  }

  function paintControls() {
    const modeToggle = el("dfModeToggle");
    if (modeToggle) modeToggle.checked = state.on;

    const autoToggle = el("dfAutoHideToggle");
    if (autoToggle) autoToggle.checked = state.autoHide;

    const slider = el("dfAutoHideSeconds");
    if (slider) slider.value = String(state.autoHideSeconds);

    const sliderValue = el("dfAutoHideValue");
    if (sliderValue) sliderValue.textContent = `${state.autoHideSeconds}s`;

    const sliderRow = el("dfAutoHideSliderRow");
    if (sliderRow) sliderRow.hidden = !state.autoHide;

    Object.entries(SHORTCUT_TOGGLES).forEach(([action, id]) => {
      const input = el(id);
      if (input) input.checked = shortcuts[action];
    });
    document.querySelectorAll("#fsKeysCard [data-shortcut]").forEach((button) => {
      const action = button.dataset.shortcut;
      const name = el(`scName-${action}`).textContent.trim();
      const active = button === recording;
      const key = keyLabel(bindings[action]);
      button.toggleAttribute("data-recording", active);
      button.querySelector("kbd").textContent = active ? "Press a key…" : key;
      button.setAttribute(
        "aria-label",
        active ? `Press a key for ${name}` : `Change shortcut for ${name} (${key})`,
      );
    });
  }

  function paintShortcutHints() {
    paintDfButtons();
    for (const [id, name] of [["resetBtn", "Reset timer"], ["swResetBtn", "Reset stopwatch"]]) {
      const button = el(id);
      if (!button) continue;
      const label = name + keyHint("reset");
      button.dataset.tip = label;
      button.setAttribute("aria-label", label);
    }
    hooks.onShortcutChange?.();
  }

  function setRecording(button, message = "") {
    recording = button;
    const status = el("scStatus");
    if (status) status.textContent = message;
    paintControls();
  }

  function cancelRecording() {
    if (recording) setRecording(null);
  }

  function eventKey(event) {
    return event.key === " " || event.code === "Space" ? "Space" : event.key.toLowerCase();
  }

  function hasModifiers(event) {
    return event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
  }

  function recordKey(event) {
    const activatesButton = !hasModifiers(event) && (event.key === "Enter" || event.key === " ");
    if (event.repeat && activatesButton) event.preventDefault();
    if (recording !== event.currentTarget || event.key === "Tab") return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      setRecording(null, "Shortcut change cancelled.");
      return;
    }
    if (event.isComposing || event.repeat) return;
    const key = eventKey(event);
    if (hasModifiers(event) || !validKey(key)) {
      if (activatesButton) event.preventDefault();
      el("scStatus").textContent = "Choose a letter, number or Space without modifier keys. Press Escape to cancel.";
      return;
    }
    event.preventDefault();
    const action = recording.dataset.shortcut;
    const conflict = Object.keys(bindings).find((other) => other !== action && bindings[other] === key);
    if (conflict) {
      const name = el(`scName-${conflict}`).textContent.trim();
      el("scStatus").textContent = `${keyLabel(key)} is already assigned to “${name}”. Choose another key.`;
      return;
    }
    if (saveShortcuts({ ...bindings, [action]: key })) {
      setRecording(null, `Shortcut set to ${keyLabel(key)}.`);
      paintShortcutHints();
    } else {
      setRecording(null, "Shortcut could not be saved.");
    }
  }

  function setOn(next, options) {
    const wanted = Boolean(next);
    const opts = options || {};
    if (!opts.paintOnly && wanted === state.on) return;
    state.on = wanted;
    if (!opts.paintOnly) writeJson(DF_KEY, state);
    applyDf(wanted);
    paintDfButtons();
    paintControls();
    if (wanted) armIdleTimer();
    else clearIdleTimer();
    if (typeof hooks.onChange === "function") hooks.onChange(wanted);
    if (!opts.silent && !wanted && !opts.paintOnly) {
      const active = document.activeElement;
      const stranded =
        !active ||
        active === document.body ||
        active.closest(".df-hidden") ||
        active.classList.contains("df-toggle-btn");
      if (stranded) focusDfToggle();
    }
  }

  /** The guarded toggle: the action-row buttons and the `D` key. Refused while
   *  any overlay is open, so a dialog is never hidden behind DF. */
  function toggle() {
    if (typeof hooks.isOverlayOpen === "function" && hooks.isOverlayOpen()) {
      return false;
    }
    setOn(!state.on);
    return true;
  }


  function isTypingTarget(node) {
    if (!node || node === document.body || node === document.documentElement) {
      return false;
    }
    if (node.isContentEditable) return true;
    if (typeof node.matches !== "function") return false;
    return Boolean(node.closest(TYPING));
  }

  function isActivatableTarget(node) {
    if (!node || node === document.body || node === document.documentElement) {
      return false;
    }
    if (typeof node.matches !== "function") return false;
    return Boolean(node.closest(ACTIVATABLE));
  }

  function keysAllowed(event) {
    if (event.defaultPrevented) return false;
    if (hasModifiers(event) || event.repeat || event.isComposing) return false;
    if (typeof hooks.isOverlayOpen === "function" && hooks.isOverlayOpen()) return false;
    if (isTypingTarget(event.composedPath()[0]) || isTypingTarget(document.activeElement)) return false;
    return true;
  }

  function onKeydown(event) {
    if (!keysAllowed(event)) return;
    const key = eventKey(event);
    if (key === "Space" && isActivatableTarget(document.activeElement)) return;
    const action = Object.keys(bindings).find((name) => bindings[name] === key);
    if (!action || shortcuts[action] === false) return;
    const run = action === "df" ? toggle : hooks[SHORTCUT_HOOKS[action]];
    if (run && run() !== false) event.preventDefault();
  }


  function wireControls() {
    document.querySelectorAll(".df-toggle-btn").forEach((button) => {
      button.addEventListener("click", () => toggle());
    });

    const modeToggle = el("dfModeToggle");
    if (modeToggle) {
      modeToggle.addEventListener("change", () => setOn(modeToggle.checked));
    }

    const autoToggle = el("dfAutoHideToggle");
    if (autoToggle) {
      autoToggle.addEventListener("change", () => {
        state.autoHide = autoToggle.checked;
        writeJson(DF_KEY, state);
        paintControls();
        armIdleTimer();
      });
    }

    const slider = el("dfAutoHideSeconds");
    if (slider) {
      slider.addEventListener("input", () => {
        const raw = Number(slider.value);
        state.autoHideSeconds = Number.isFinite(raw)
          ? Math.min(AUTO_HIDE_MAX, Math.max(AUTO_HIDE_MIN, Math.round(raw)))
          : AUTO_HIDE_DEFAULT;
        writeJson(DF_KEY, state);
        paintControls();
        armIdleTimer();
      });
    }

    Object.entries(SHORTCUT_TOGGLES).forEach(([name, id]) => {
      const input = el(id);
      if (!input) return;
      input.addEventListener("change", () => {
        saveShortcuts(bindings, { ...shortcuts, [name]: input.checked });
        paintControls();
        paintShortcutHints();
      });
    });
    document.querySelectorAll("#fsKeysCard [data-shortcut]").forEach((button) => {
      button.addEventListener("click", () => {
        button.focus();
        setRecording(button, "Press a key. Press Escape to cancel.");
      });
      button.addEventListener("keydown", recordKey);
      button.addEventListener("blur", () => {
        if (recording === button) cancelRecording();
      });
    });
    el("scResetBindings")?.addEventListener("click", () => {
      const saved = saveShortcuts(DEFAULT_BINDINGS);
      setRecording(null, saved ? "Default shortcuts restored." : "Shortcuts could not be reset.");
      if (saved) paintShortcutHints();
    });
  }

  function wireActivity() {
    IDLE_EVENTS.forEach((name) => {
      document.addEventListener(name, noteActivity, { passive: true });
    });
    /* Tabbing into the chrome has to reveal it: a keyboard user has no
       pointermove to bring the controls back. */
    document.addEventListener(
      "focusin",
      () => {
        if (document.body.classList.contains("df-idle")) noteActivity();
      },
      true,
    );
    window.addEventListener("resize", () => {
      if (!state.on) return;
      armIdleTimer();
    });
  }

  return {
    /** Called once from timer.js, with the timer's own actions. */
    init(options) {
      loadState();
      loadShortcuts();
      hooks = options || {};
      wireControls();
      wireActivity();
      if (!started) {
        document.addEventListener("keydown", onKeydown);
        started = true;
      }
      setOn(state.on, { paintOnly: true, silent: true });
      paintShortcutHints();
      return this;
    },

    /** Re-reads storage into the settings controls (called when the settings
     *  modal opens, so a control never shows a stale value). */
    refreshControls() {
      loadState();
      loadShortcuts();
      setRecording(null);
      paintShortcutHints();
      if (state.on) armIdleTimer();
    },

    isOn() {
      return state.on;
    },
    toggle,
    validBindings,
    keyHint,
    cancelRecording,
    setOn(next) {
      setOn(next, { silent: true });
    },
    state() {
      return { ...state };
    },
    shortcuts() {
      return { ...shortcuts };
    },
    hiddenSelectors() {
      return HIDDEN_SELECTORS.slice();
    },
  };
})();
