window.PomoraNotice = (() => {
  const LIMIT = 3;
  const MIN_MS = 6000;
  const MAX_MS = 12000;
  const MS_PER_CHAR = 45;
  const EXIT_MS = 240;
  const TYPE_TITLE = { success: "Done", error: "Didn't work", info: "Note" };

  let stack = null;
  const open = [];

  function host() {
    if (stack && document.body.contains(stack)) return stack;
    stack = document.createElement("div");
    stack.className = "notice-stack";
    stack.id = "noticeStack";
    /* A named region, not a live one: the announcements belong to each notice,
       so a stack of three is three messages, not one long string. */
    stack.setAttribute("role", "region");
    stack.setAttribute("aria-label", "Notifications");
    document.body.appendChild(stack);
    return stack;
  }

  function readTime(text) {
    return Math.min(
      MAX_MS,
      Math.max(MIN_MS, String(text || "").length * MS_PER_CHAR + 2500),
    );
  }

  /** The app's existing copy already separates headline from detail with an em
   *  dash — "Focus session complete — 25-minute break starting." — so the
   *  hierarchy comes out of the sentence rather than a second argument at forty
   *  call sites. */
  function split(message, title) {
    const text = String(message == null ? "" : message).trim();
    if (title) return { title: String(title), message: text };
    for (const dash of [" — ", " – ", " - "]) {
      const at = text.indexOf(dash);
      if (at > 0) {
        return {
          title: text.slice(0, at).trim(),
          message: text.slice(at + dash.length).trim(),
        };
      }
    }
    return { title: "", message: text };
  }

  function stopClock(item) {
    if (item.timer) clearTimeout(item.timer);
    item.timer = null;
  }

  function dismiss(item, immediate) {
    if (!item || item.gone) return;
    item.gone = true;
    stopClock(item);
    const index = open.indexOf(item);
    if (index !== -1) open.splice(index, 1);
    const node = item.node;
    node.classList.remove("is-in");
    node.classList.add("is-out");
    if (immediate) {
      node.remove();
      return;
    }
    setTimeout(() => node.remove(), EXIT_MS);
  }

  function startClock(item, ms) {
    stopClock(item);
    item.remaining = ms;
    item.paused = false;
    item.startedAt = Date.now();
    if (!ms) return;
    item.timer = setTimeout(() => dismiss(item), ms);
  }

  function hold(item) {
    if (!item.timer) return;
    clearTimeout(item.timer);
    item.timer = null;
    item.paused = true;
    item.remaining = Math.max(0, item.remaining - (Date.now() - item.startedAt));
  }

  function release(item) {
    if (!item.paused || item.gone) return;
    item.paused = false;
    if (item.remaining <= 0) {
      dismiss(item);
      return;
    }
    startClock(item, item.remaining);
  }

  function show(options) {
    const opts = typeof options === "string" ? { message: options } : options || {};
    const type =
      opts.type === "error" || opts.type === "success" ? opts.type : "info";
    const parts = split(opts.message, opts.title);
    const title = parts.title || TYPE_TITLE[type];
    const asked = Number(opts.timeout) || 0;
    const lifetime =
      type === "error"
        ? 0
        : asked
          ? Math.max(MIN_MS, asked)
          : readTime(`${title} ${parts.message}`);

    const node = document.createElement("section");
    node.className = `notice notice--${type}`;
    /* The lifetime is on the element so a test (and anyone reading the DOM)
       can see what the notice promised; nothing styles it. */
    node.dataset.ms = String(lifetime);
    node.setAttribute("role", type === "error" ? "alert" : "status");
    node.setAttribute("aria-live", type === "error" ? "assertive" : "polite");
    node.setAttribute("aria-atomic", "true");

    const body = document.createElement("div");
    body.className = "notice-body";
    const titleEl = document.createElement("p");
    titleEl.className = "notice-title";
    const textEl = document.createElement("p");
    textEl.className = "notice-message";
    body.append(titleEl, textEl);

    const close = document.createElement("button");
    close.type = "button";
    close.className = "notice-close";
    close.setAttribute("aria-label", "Dismiss notification");
    const glyph = document.createElement("span");
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = "\u00d7";
    close.appendChild(glyph);

    node.append(body, close);

    const item = {
      node,
      timer: null,
      remaining: 0,
      startedAt: 0,
      paused: false,
      gone: false,
    };
    open.push(item);
    host().appendChild(node);

    /* Filled a frame later: a live region that gains its text in the same tick
       it enters the document is announced inconsistently across readers. */
    window.requestAnimationFrame(() => {
      if (item.gone) return;
      titleEl.textContent = title;
      textEl.textContent = parts.message;
      node.classList.add("is-in");
    });

    close.addEventListener("click", () => dismiss(item));
    node.addEventListener("pointerenter", () => hold(item));
    node.addEventListener("pointerleave", () => release(item));
    node.addEventListener("focusin", () => hold(item));
    node.addEventListener("focusout", (event) => {
      if (!node.contains(event.relatedTarget)) release(item);
    });

    startClock(item, lifetime);

    /* Oldest goes first: four stacked cards is a wall, and the newest is the one
       the user just caused. */
    while (open.length > LIMIT) dismiss(open[0], true);

    return {
      node,
      dismiss: () => dismiss(item),
    };
  }

  function dismissAll() {
    open.slice().forEach((item) => dismiss(item, true));
  }

  return { show, dismissAll };
})();
