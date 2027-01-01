// Manual session entry for Pomora (study-tools plan F1).
//
// This module owns the form and its validation matrix. The store write, the
// duplicate lookup, the confirm dialog and the re-render belong to timer.js and
// arrive through init(), because they need the timer's own closures. Keeping the
// form here stops timer.js growing a whole feature (plan §8, risk 13).
//
// Date rule (§5.2): the user enters a START and a duration. The stored record
// keeps `start` as entered and `date`/`end` as start + duration, which is what
// every existing reader already treats as the session's instant.
const ManualSession = (() => {
  /* A minute of slack. Entering "now" should never be rejected because the
     clock moved between typing and saving. */
  const TOLERANCE_MS = 60000;
  const MAX_MINUTES = 1440;
  const TYPES = ["focus", "short", "long"];

  const el = {};
  let ctx = null;
  let editing = null;
  let invalidField = null;

  const byId = (id) => document.getElementById(id);
  const pad2 = (value) => String(value).padStart(2, "0");

  function cache() {
    el.modal = byId("manualSessionModal");
    if (!el.modal) return false;
    el.backdrop = byId("manualSessionBackdrop");
    el.close = byId("manualSessionClose");
    el.cancel = byId("manualSessionCancel");
    el.form = byId("manualSessionForm");
    el.title = byId("manualSessionTitle");
    el.save = byId("manualSessionSave");
    el.date = byId("manualSessionDate");
    el.time = byId("manualSessionTime");
    el.duration = byId("manualSessionDuration");
    el.type = byId("manualSessionType");
    el.subject = byId("manualSessionSubject");
    el.task = byId("manualSessionTask");
    el.error = byId("manualSessionError");
    return true;
  }

  function subjectValues() {
    const source = byId("subjectSelect");
    if (!source) return [];
    return [...source.options]
      .map((option) => option.value)
      .filter((value) => value);
  }

  function fillSubjects(selected) {
    if (!el.subject) return;
    el.subject.innerHTML = "";
    const none = document.createElement("option");
    none.value = "";
    none.textContent = "No subject";
    el.subject.appendChild(none);

    subjectValues().forEach((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      el.subject.appendChild(option);
    });

    /* A CSV import can carry a subject that is not in the fixed list. Show it
       instead of silently dropping it on edit. */
    if (selected && !subjectValues().includes(selected)) {
      const option = document.createElement("option");
      option.value = selected;
      option.textContent = selected;
      el.subject.appendChild(option);
    }

    el.subject.value = selected || "";
  }

  /* Tasks come from the planner, so the form cannot offer a task that does not
     exist. A record whose task was deleted keeps its id only long enough to be
     shown as deleted, never silently re-pointed (D11). */
  function fillTasks(selectedId, fallbackTitle) {
    if (!el.task) return;
    const list = typeof ctx.tasks === "function" ? ctx.tasks() : [];
    el.task.innerHTML = "";

    const none = document.createElement("option");
    none.value = "";
    none.textContent = "No task";
    el.task.appendChild(none);

    list.forEach((task) => {
      const option = document.createElement("option");
      option.value = task.id;
      option.textContent = `${task.status === "done" ? "✓ " : ""}${
        task.title || "Untitled"
      }`;
      el.task.appendChild(option);
    });

    if (selectedId && !list.some((task) => task.id === selectedId)) {
      const option = document.createElement("option");
      option.value = selectedId;
      option.textContent = `${fallbackTitle || "Deleted task"} (deleted)`;
      el.task.appendChild(option);
    }

    el.task.value = selectedId || "";
  }

  function showError(message, field = null) {
    if (!el.error) return;
    invalidField?.removeAttribute("aria-invalid");
    invalidField?.removeAttribute("aria-describedby");
    invalidField = field;
    el.error.textContent = message;
    el.error.hidden = !message;
    if (field) {
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", el.error.id);
      field.focus();
    }
  }

  function setEditing(record) {
    editing = record || null;
    if (el.title) {
      el.title.textContent = editing ? "Edit session" : "Add session";
    }
    if (el.save) {
      el.save.textContent = editing ? "Save changes" : "Add session";
    }
  }

  function splitLocalStart(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return {
      date: `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
        date.getDate(),
      )}`,
      time: `${pad2(date.getHours())}:${pad2(date.getMinutes())}`,
    };
  }

  function prefill(record) {
    const minutes = ctx.defaultMinutes();
    let start = null;

    if (record) {
      start = splitLocalStart(record.start || record.date);
    }
    if (!start) {
      /* New entry: default to a block that has just finished, so an untouched
         form is always valid instead of failing the future check. */
      start = splitLocalStart(
        new Date(Date.now() - minutes * 60000).toISOString(),
      );
    }
    if (!start) return;

    if (el.date) el.date.value = start.date;
    if (el.time) el.time.value = start.time;
    if (el.duration) el.duration.value = String(record ? record.duration : minutes);

    if (el.type) {
      el.type.value =
        record && TYPES.includes(record.type) ? record.type : "focus";
    }
    fillSubjects(record ? record.subject || "" : "");

    const linkedId =
      record === null && typeof ctx.currentTaskId === "function"
        ? ctx.currentTaskId()
        : null;
    fillTasks(
      record ? record.taskId || "" : linkedId || "",
      record ? record.taskTitle : null,
    );
  }

  function readStart() {
    if (!el.date || !el.time) return null;
    if (!el.date.value || !el.time.value) return null;
    const [year, month, day] = el.date.value.split("-").map(Number);
    const [hours, minutes] = el.time.value.split(":").map(Number);
    if ([year, month, day, hours, minutes].some((part) => !Number.isFinite(part)))
      return null;
    const date = new Date(year, month - 1, day, hours, minutes, 0, 0);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function validate() {
    const start = readStart();
    if (!start) {
      return {
        error: "Pick a start date and time.",
        field: el.date?.value && !el.time?.value ? el.time : el.date,
      };
    }

    const rawDuration = (el.duration && el.duration.value) || "";
    const duration = Number(rawDuration);
    if (!rawDuration.trim() || !Number.isFinite(duration) || duration <= 0) {
      return { error: "Enter a duration in minutes.", field: el.duration };
    }
    if (duration > MAX_MINUTES) {
      return { error: "Sessions longer than 24 hours can't be logged.", field: el.duration };
    }

    const startMs = start.getTime();
    const endMs = startMs + duration * 60000;
    const limit = Date.now() + TOLERANCE_MS;
    if (startMs > limit) {
      return {
        error: "That start time is in the future.",
        field: start.toDateString() === new Date(limit).toDateString() ? el.time : el.date,
      };
    }
    if (endMs > limit) return { error: "That session ends in the future.", field: el.duration };

    return {
      value: {
        start: start.toISOString(),
        duration,
        subject: (el.subject && el.subject.value) || "",
        type: (el.type && el.type.value) || "focus",
        taskId: (el.task && el.task.value) || null,
      },
    };
  }

  function duplicateMessage(record) {
    const when = splitLocalStart(record.start || record.date);
    const subject = (record.subject || "").trim();
    const what =
      record.type === "focus"
        ? subject || "an unspecified subject"
        : "a break";
    return `You already logged ${record.duration} min of ${what} at ${
      when ? when.time : "that time"
    }.`;
  }

  async function submit(event) {
    if (event) event.preventDefault();
    if (!ctx) return;

    const result = validate();
    if (result.error) {
      showError(result.error, result.field);
      return;
    }
    showError("");

    const value = result.value;
    const duplicate = ctx.findDuplicate(value, editing ? editing.id : null);
    if (duplicate) {
      /* Adding is not destructive, so the confirm uses the primary treatment
         rather than the red danger one showConfirm defaults to. */
      const proceed = await ctx.confirm(duplicateMessage(duplicate), "Add anyway", {
        detail: "The extra entry can be deleted from the session log.",
        danger: false,
        tile: "pencil",
      });
      if (!proceed) return;
    }

    /* `id` is what makes the store edit rather than append. */
    const payload = editing ? { ...value, id: editing.id } : value;

    if (el.save) el.save.disabled = true;
    let outcome = null;
    try {
      outcome = ctx.save(payload);
    } finally {
      if (el.save) el.save.disabled = false;
    }

    if (!outcome || !outcome.ok) {
      showError(
        (outcome && outcome.error) ||
          "That session could not be saved. Your data is unchanged.",
      );
      return;
    }
    close();
  }

  function open(record) {
    if (!ctx || !el.modal) return false;
    if (!ctx.canRecord()) return false;
    setEditing(record);
    showError("");
    prefill(record);
    el.modal.classList.add("open");
    el.modal.setAttribute("aria-hidden", "false");
    /* The overlay stack returns focus on close; land it on the first field
       rather than the ✕, which is the first focusable node in the DOM. */
    requestAnimationFrame(() => {
      if (!el.modal.classList.contains("open")) return;
      if (el.date) el.date.focus({ preventScroll: true });
    });
    return true;
  }

  function close() {
    if (!el.modal) return;
    el.modal.classList.remove("open");
    el.modal.setAttribute("aria-hidden", "true");
    editing = null;
    showError("");
  }

  function init(options) {
    ctx = options || null;
    if (!cache() || !ctx) return false;

    if (el.form) el.form.addEventListener("submit", submit);
    el.form?.addEventListener("input", (event) => {
      if (event.target === invalidField) showError("");
    });
    if (el.close) el.close.addEventListener("click", close);
    if (el.cancel) el.cancel.addEventListener("click", close);
    if (el.backdrop) el.backdrop.addEventListener("click", close);

    return true;
  }

  return {
    init,
    open,
    close,
    isOpen: () => Boolean(el.modal && el.modal.classList.contains("open")),
    validate,
  };
})();
