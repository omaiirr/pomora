const StudyPanel = (() => {
  "use strict";

  const KEY = "pomoraTools";
  const FAV_KEY = "pomoraSoundFavourites";
  const DEFAULTS = { enabled: true, collapsed: false };

  const SOUNDS = [
    { id: "noise:brown", name: "Deep hum", category: "Noise", noise: "brown" },
    { id: "noise:pink", name: "Soft hiss", category: "Noise", noise: "pink" },
    { id: "noise:white", name: "Bright static", category: "Noise", noise: "white" },
    { id: "file", name: "My file", category: "My files", file: true },
  ];
  const CATEGORY_ORDER = ["Ambience", "Noise", "My files"];
  /* What a stored favourite may name. Ambience ids are the audio module's to
     own, so this checks the shape and lets the library filter the rest. */
  const KNOWN_ID = /^(?:noise:[a-z]+|ambience:[a-z0-9-]+|file)$/;

  const MEDIA = window.matchMedia("(max-width: 860px)");
  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)");

  let state = { ...DEFAULTS };
  let els = {};
  let bridge = null;
  let started = false;
  let lastSignature = "";
  let lastAudioSignature = "";
  let favourites = [];
  let search = "";
  /* The composer's own state: the id a just-added row is found by when it
     repaints, so the new task can flash once and be scrolled into view. */
  let lastAddedId = null;
  let addFlashTimer = null;
  /* Which row's drawer is open (3.4). One at a time, keyed by task id, and
     cleared when that task leaves the list so a stale id cannot open a
     neighbour on the next render. */
  let openTaskId = null;
  /* The completion being offered back. It holds the id and the title, because
     by the time it paints the row may already be struck through and out of
     reach; the undo is a second write of the same store, not a rollback. */
  let undoState = null;
  let undoTimer = null;
  /* Seven seconds: the bar is a message to read and a button to press, and 4.2 s
     was not enough for either at a comfortable reading speed (4.0). */
  const UNDO_MS = 7000;

  function el(id) {
    return document.getElementById(id);
  }

  /** The whole library, in one list. The bundled loops are the audio module's
   *  (it is the one that fetches them), so their names arrive through the
   *  bridge — a second copy here is how two lists start disagreeing. */
  function catalogue() {
    let loops = [];
    try {
      if (bridge && typeof bridge.audioCatalogue === "function") {
        loops = bridge.audioCatalogue() || [];
      }
    } catch (error) {
      loops = [];
    }
    const ambient = loops.map((item) => ({
      id: `ambience:${item.id}`,
      name: item.name,
      category: "Ambience",
      ambience: item.id,
    }));
    return ambient.concat(SOUNDS);
  }


  function load() {
    let saved = {};
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "null");
      saved = raw && typeof raw === "object" ? raw : {};
    } catch (error) {
      saved = {};
    }
    state = {
      enabled: saved.enabled !== false,
      collapsed: saved.collapsed === true,
    };
    try {
      const rawFav = JSON.parse(localStorage.getItem(FAV_KEY) || "null");
      favourites = Array.isArray(rawFav)
        ? rawFav.filter((id) => typeof id === "string" && KNOWN_ID.test(id))
        : [];
    } catch (error) {
      favourites = [];
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (error) {
      /* Settings, not content: a failed write loses a preference, never work. */
    }
  }

  function saveFavourites() {
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify(favourites));
    } catch (error) {
      /* Same rule: a memory, not content. */
    }
  }


  const CHECK_GLYPH =
    '<svg class="uo-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 13 5 5 9-11" /></svg>';

  function formatMinutes(minutes) {
    if (bridge && typeof bridge.formatMinutes === "function") {
      return bridge.formatMinutes(minutes);
    }
    return `${Math.round(minutes)}m`;
  }

  function shortDate(value) {
    if (!value) return "";
    const date = new Date(`${value}T12:00:00`);
    if (Number.isNaN(date.getTime())) return String(value);
    try {
      return date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      });
    } catch (error) {
      return String(value);
    }
  }

  /** The drawer's four facts (3.4). Everything a task knows that a row cannot
   *  act on lives here: the row states the title, the drawer states the rest, so
   *  a new field is a line in this list rather than a wider row. `—` is a real
   *  answer — "nothing recorded" is information. */
  function factList(task, snapshot) {
    const logged =
      snapshot.canRecord && task.minutes > 0 ? formatMinutes(task.minutes) : "—";
    return [
      ["Planned", task.estimate || "—"],
      ["Logged", logged],
      ["Subject", task.subject || "—"],
      ["Due", shortDate(task.dueDate) || "—"],
    ];
  }

  function taskRow(task, snapshot) {
    const row = document.createElement("li");
    row.className = "tools-task";
    row.dataset.taskId = task.id;
    if (task.status === "done") row.classList.add("is-done");
    if (task.id === snapshot.linkedId) row.classList.add("is-linked");
    const open = task.id === openTaskId;
    if (open) row.classList.add("is-open");

    /* A real checkbox completes the task: the old dot only marked the linked
       row, so it looked like a control that did nothing. The checkbox is the
       completion control and the title beside it chooses the task. */
    const head = document.createElement("div");
    head.className = "tools-task-row";

    const checkWrap = document.createElement("label");
    checkWrap.className = "tools-task-check-wrap";
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "tools-task-check";
    check.checked = task.status === "done";
    check.dataset.action = "toggle";
    check.dataset.taskId = task.id;
    check.setAttribute(
      "aria-label",
      `${check.checked ? "Reopen" : "Complete"} ${task.title}`,
    );
    check.addEventListener("change", () => completeTask(task.id, snapshot));
    checkWrap.appendChild(check);
    head.appendChild(checkWrap);

    /* The title does two things at once: it files the block under this task and
       it opens the drawer below. */
    const link = document.createElement("button");
    link.type = "button";
    link.className = "tools-task-name";
    link.dataset.action = "link";
    link.dataset.taskId = task.id;
    link.title = `File this session under ${task.title}`;
    link.setAttribute("aria-expanded", open ? "true" : "false");
    if (task.id === snapshot.linkedId) {
      link.setAttribute("aria-current", "true");
    }
    const title = document.createElement("span");
    title.className = "tools-task-t";
    title.textContent = task.title;
    link.appendChild(title);
    if (task.id === snapshot.linkedId) {
      const sr = document.createElement("span");
      sr.className = "sr-only";
      sr.textContent = " (this session is filed under it)";
      link.appendChild(sr);
    }
    head.appendChild(link);
    row.appendChild(head);

    if (!open) return row;

    const facts = document.createElement("div");
    facts.className = "tools-facts";
    factList(task, snapshot).forEach(([label, value]) => {
      const fact = document.createElement("span");
      fact.className = "tools-fact";
      const key = document.createElement("em");
      key.textContent = label;
      const text = document.createElement("b");
      text.textContent = value;
      fact.append(key, text);
      facts.appendChild(fact);
    });
    row.appendChild(facts);

    const acts = document.createElement("div");
    acts.className = "tools-drawer-acts";
    const start = document.createElement("button");
    start.type = "button";
    start.className = "tools-drawer-btn is-primary";
    start.dataset.action = "start";
    start.dataset.taskId = task.id;
    start.innerHTML = '<svg class="uo-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m8 5 11 7-11 7Z"/></svg> Start focus';
    start.title = `Start focus on ${task.title}`;
    if (task.status !== "done") acts.appendChild(start);

    const complete = document.createElement("button");
    complete.type = "button";
    complete.className = "tools-drawer-btn";
    complete.dataset.action = "complete";
    complete.dataset.taskId = task.id;
    complete.setAttribute("role", "checkbox");
    complete.setAttribute(
      "aria-checked",
      task.status === "done" ? "true" : "false",
    );
    complete.textContent = task.status === "done" ? "Reopen" : "Complete";
    complete.title =
      task.status === "done" ? "Reopen this task" : "Complete this task";
    acts.appendChild(complete);

    row.appendChild(acts);
    return row;
  }

  function paintToday(snapshot) {
    if (!els.today) return;
    const today = snapshot ? snapshot.today : null;
    if (!today) {
      els.today.textContent = "";
      return;
    }
    const blocks = today.blocks || 0;
    const minutes = today.minutes || 0;
    if (!blocks) {
      els.today.textContent = "";
      return;
    }
    const label = blocks === 1 ? "1 session" : `${blocks} sessions`;
    els.today.textContent = minutes
      ? `Today · ${label} · ${formatMinutes(minutes)}`
      : `Today · ${label}`;
  }


  function goalFigure(days) {
    if (days === null || days === undefined) return "";
    if (days === 0) return "today";
    if (days === 1) return "tomorrow";
    if (days === -1) return "yesterday";
    return days > 0 ? `${days} days` : `${Math.abs(days)} days ago`;
  }

  function goalWhen(value) {
    const date = new Date(`${value}T12:00:00`);
    if (Number.isNaN(date.getTime())) return String(value || "");
    try {
      return date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      });
    } catch (error) {
      return String(value || "");
    }
  }

  /** The plan, through the bridge: the panel never opens `pomoraGoals` itself,
   *  for the same reason it never opens `plannerTasks`. */
  function goalPlan() {
    if (!bridge || typeof bridge.goals !== "function") {
      return { exam: null, targets: [] };
    }
    try {
      return bridge.goals() || { exam: null, targets: [] };
    } catch (error) {
      return { exam: null, targets: [] };
    }
  }

  function paintExam(exam) {
    if (!els.examFigure) return;
    const days =
      exam && !exam.missingEvent && bridge && typeof bridge.daysUntil === "function"
        ? bridge.daysUntil(exam.date)
        : null;
    els.examFigure.textContent = exam ? goalFigure(days) : "";
    if (els.examRow)     els.examRow.hidden = !exam;
    if (els.examEmpty) els.examEmpty.hidden = Boolean(exam);
    if (els.examName) els.examName.textContent = exam ? exam.name : "";
    if (els.examDate) {
      els.examDate.textContent = exam?.missingEvent
        ? "Linked event unavailable"
        : exam ? goalWhen(exam.date) + (exam.eventId ? " · Calendar event" : "") : "";
    }
    if (els.examAddBtn) els.examAddBtn.hidden = Boolean(exam);
  }

  /** One row per target: the subject, what the week has logged of it, and a
   *  tube for the same number. The tube is a width on a token, never a colour:
   *  a theme repaints it, and 0 % is a real state rather than an empty box. */
  function paintWeek(targets, week) {
    if (!els.weekList) return;
    const list = Array.isArray(targets) ? targets : [];
    const logged = (week && week.bySubject) || {};
    els.weekList.innerHTML = "";
    list.forEach((target) => {
      const minutes = logged[String(target.subject).toLowerCase()] || 0;
      const pct = target.minutes
        ? Math.min(100, Math.round((minutes / target.minutes) * 100))
        : 0;
      const item = document.createElement("li");
      const row = document.createElement("button");
      row.type = "button";
      row.className =
        "tools-week-row" + (minutes >= target.minutes ? " is-met" : "");
      row.dataset.goalSubject = target.subject;
      row.title = `Change the weekly target for ${target.subject}`;
      row.setAttribute(
        "aria-label",
        `${target.subject}: ${formatMinutes(minutes)} of ${formatMinutes(target.minutes)} this week. Change the target.`,
      );
      const name = document.createElement("span");
      name.className = "tools-week-sub";
      name.textContent = target.subject;
      const figure = document.createElement("span");
      figure.className = "tools-week-fig";
      figure.textContent = `${formatMinutes(minutes)} of ${formatMinutes(target.minutes)}`;
      const tube = document.createElement("span");
      tube.className = "tools-week-bar";
      tube.setAttribute("aria-hidden", "true");
      const fill = document.createElement("span");
      fill.style.setProperty("--wk", `${pct}%`);
      tube.appendChild(fill);
      row.append(name, figure, tube);
      item.appendChild(row);
      els.weekList.appendChild(item);
    });
    els.weekList.hidden = !list.length;
    if (els.weekEmpty) els.weekEmpty.hidden = list.length > 0;
  }

  function paintGoals(snapshot) {
    if (!snapshot) return;
    const goals = snapshot.goals || { exam: null, targets: [] };
    paintExam(goals.exam);
    paintWeek(goals.targets, snapshot.week);
  }

  /* The two editors are the panel's own view state, like the open drawer: they
     are forms in the markup, not rows painted from the snapshot, so a repaint
     cannot wipe a half-typed date or a number being entered. */
  function goalFormOpen() {
    if (el("studyPlanPane")?.hidden) return false;
    return Boolean(
      (els.examForm && !els.examForm.hidden) ||
        (els.targetForm && !els.targetForm.hidden),
    );
  }

  function paintExamForm() {
    if (!els.examSaveBtn || !els.examDateInput) return;
    const missingEvent = els.examDateInput.disabled && !els.examEvent.selectedOptions[0]?.dataset.date;
    els.examSaveBtn.disabled = missingEvent || !els.examInput?.value.trim() || !els.examDateInput.value;
  }

  function addExamEventOption(event) {
    const date = new Date(`${event.date}T12:00:00`).toLocaleDateString("en-GB", {
      day: "numeric", month: "short", year: "numeric",
    });
    const when = event.start ? `${date}, ${event.start}` : date;
    const option = new Option(`${event.title} · ${when}`, `event:${event.id}`);
    option.dataset.date = event.date;
    els.examEvent.add(option);
  }

  function applyExamEvent() {
    const date = els.examEvent.selectedOptions[0]?.dataset.date;
    const linked = els.examEvent.value.startsWith("event:");
    els.examDateInput.disabled = linked;
    els.examDateLabel.textContent = date ? "Date from calendar" : linked ? "Previous date" : "Date";
    if (date) els.examDateInput.value = date;
    paintExamForm();
  }

  function fillExamEvents(value) {
    els.examEvent.length = 2;
    const events = bridge.examEvents();
    events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
    events.forEach(addExamEventOption);
    els.examEvent.value = value;
    if (els.examEvent.selectedIndex < 0) {
      els.examEvent.add(new Option("Linked event unavailable", value));
      els.examEvent.value = value;
    }
    applyExamEvent();
  }

  function openExamForm() {
    if (!els.examForm) return;
    closeTargetForm();
    const exam = goalPlan().exam;
    if (els.examInput) els.examInput.value = exam ? exam.name : "";
    if (els.examDateInput) els.examDateInput.value = exam ? exam.date : "";
    fillExamEvents(exam?.eventId ? `event:${exam.eventId}` : "");
    if (els.examClearBtn) els.examClearBtn.hidden = !exam;
    els.examForm.hidden = false;
    if (els.examAddBtn) els.examAddBtn.setAttribute("aria-expanded", "true");
    if (els.examEditBtn) els.examEditBtn.setAttribute("aria-expanded", "true");
    const field = els.examInput || els.examDateInput;
    if (field) field.focus({ preventScroll: true });
  }

  function closeExamForm() {
    if (!els.examForm) return;
    els.examForm.hidden = true;
    if (els.examAddBtn) els.examAddBtn.setAttribute("aria-expanded", "false");
    if (els.examEditBtn) els.examEditBtn.setAttribute("aria-expanded", "false");
  }

  function saveExam() {
    if (!bridge || typeof bridge.setExam !== "function") return;
    if (!els.examInput?.value.trim() || !els.examDateInput?.value) return;
    const exam = {
      name: els.examInput.value,
      date: els.examDateInput.value,
    };
    const source = els.examEvent.value;
    if (source === "create") {
      const result = bridge.createExamEvent(exam);
      if (result.event) {
        addExamEventOption(result.event);
        els.examEvent.value = `event:${result.event.id}`;
        applyExamEvent();
      }
      if (!result.saved) return;
    } else {
      if (source) exam.eventId = source.slice("event:".length);
      if (!bridge.setExam(exam)) return;
    }
    closeExamForm();
    render(true);
    els.examEditBtn?.focus({ preventScroll: true });
  }

  /** Every subject the target editor can offer: the page's list, plus any
   *  subject a target already names — a subject can lose its last task and
   *  keep its plan. */
  function goalSubjects() {
    const pool = subjectList().slice();
    const seen = new Set(pool.map((name) => String(name).toLowerCase()));
    goalPlan().targets.forEach((target) => {
      const key = String(target.subject).toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      pool.push(target.subject);
    });
    return pool;
  }

  function fillGoalSubjects(prefer) {
    if (!els.targetSubject) return;
    const pool = goalSubjects();
    const wanted = String(prefer || "").trim();
    if (
      wanted &&
      !pool.some((name) => name.toLowerCase() === wanted.toLowerCase())
    ) {
      pool.push(wanted);
    }
    els.targetSubject.innerHTML = "";
    pool.forEach((name) => {
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      els.targetSubject.appendChild(option);
    });
    if (wanted) {
      const match = pool.find(
        (name) => name.toLowerCase() === wanted.toLowerCase(),
      );
      if (match) els.targetSubject.value = match;
    }
  }

  function goalMinutesFor(subject) {
    const key = String(subject).toLowerCase();
    const found = goalPlan().targets.find(
      (target) => target.subject.toLowerCase() === key,
    );
    return found ? found.minutes : 0;
  }

  function openTargetForm(subject) {
    if (!els.targetForm) return;
    closeExamForm();
    fillGoalSubjects(subject || null);
    paintTargetForm();
    els.targetForm.hidden = false;
    if (els.weekAddBtn) els.weekAddBtn.setAttribute("aria-expanded", "true");
    if (els.targetHours) els.targetHours.focus({ preventScroll: true });
  }

  function paintTargetForm() {
    const minutes = els.targetSubject ? goalMinutesFor(els.targetSubject.value) : 0;
    if (els.targetHours) els.targetHours.value = minutes ? String(minutes / 60) : "";
    if (els.targetClearBtn) els.targetClearBtn.hidden = !minutes;
  }

  function closeTargetForm() {
    if (!els.targetForm) return;
    els.targetForm.hidden = true;
    if (els.weekAddBtn) els.weekAddBtn.setAttribute("aria-expanded", "false");
  }

  function saveTarget() {
    if (!bridge || typeof bridge.setTarget !== "function") return;
    if (!els.targetSubject) return;
    const hours = Number(els.targetHours ? els.targetHours.value : 0);
    const minutes =
      Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : 0;
    if (!bridge.setTarget(els.targetSubject.value, minutes)) return;
    closeTargetForm();
    render(true);
  }

  function closeGoalForms() {
    closeExamForm();
    closeTargetForm();
  }

  function paintTasks(snapshot) {
    if (!els.taskList) return;
    const active = snapshot.tasks.filter((t) => t.status !== "done");
    const done = snapshot.tasks.filter((t) => t.status === "done");
    const queued = active.filter((task) => task.id !== snapshot.linkedId);
    if (els.count) {
      els.count.textContent = `${queued.length} queued`;
    }

    /* A drawer cannot outlive its task: the id is the only handle the panel
       keeps, so a deleted or completed task closes its drawer here rather than
       leaving the next row looking open. */
    if (openTaskId && !snapshot.tasks.some((task) => task.id === openTaskId)) {
      openTaskId = null;
    }

    els.taskList.innerHTML = "";
    const visible = active.filter((task) => task.id !== snapshot.linkedId || task.id === openTaskId);
    if (!visible.length) {
      const empty = document.createElement("li");
      empty.className = "tools-empty";
      empty.textContent = snapshot.tasks.length
        ? "You’re caught up. Add a task to plan what’s next."
        : "Add a task to start your queue.";
      els.taskList.appendChild(empty);
    } else {
      visible.forEach((task) => {
        els.taskList.appendChild(taskRow(task, snapshot));
      });
    }

    if (els.doneList) {
      els.doneList.innerHTML = "";
      done.forEach((task) => {
        els.doneList.appendChild(taskRow(task, snapshot));
      });
    }
    if (els.doneGroup) els.doneGroup.hidden = !done.length;
    if (els.doneCount) els.doneCount.textContent = String(done.length);
    paintAdd();
  }

  function linkedTask(snapshot) {
    if (!snapshot.linkedId) return null;
    return snapshot.tasks.find((task) => task.id === snapshot.linkedId) || null;
  }

  /** The strip's figure (3.4): the time spent on the linked task, because that
   *  is the one number that changes while a block runs. It is not a progress
   *  bar: `estimate` is free text a student wrote, so "25m logged" states what
   *  happened and "of 40m" would be inventing a scale. */
  function paintNow(snapshot) {
    if (!els.nowFigure) return;
    const task = linkedTask(snapshot);
    if (!task) {
      els.nowFigure.textContent = "";
      return;
    }
    const minutes = snapshot.canRecord ? task.minutes : 0;
    els.nowFigure.textContent = minutes > 0 ? `${formatMinutes(minutes)} logged` : "not started";
  }

  /** The tick only takes up room when there is a linked task to finish. */
  function paintDone(snapshot) {
    if (!els.doneBtn) return;
    const task = linkedTask(snapshot);
    const usable = Boolean(task) && task.status !== "done";
    const hadFocus = document.activeElement === els.doneBtn;
    els.doneBtn.hidden = !usable;
    els.doneBtn.disabled = !usable;
    if (!usable) {
      if (hadFocus) el("taskChip")?.focus({ preventScroll: true });
      return;
    }
    const label = `Complete ${task.title}`;
    els.doneBtn.title = label;
    els.doneBtn.setAttribute("aria-label", label);
  }


  function paintUndo() {
    if (!els.undo) return;
    els.undo.hidden = !undoState;
    if (!undoState) return;
    if (els.undoText) {
      els.undoText.textContent = `Completed \u201c${undoState.title}\u201d`;
    }
  }

  function clearUndo() {
    if (undoTimer) clearTimeout(undoTimer);
    undoTimer = null;
    undoState = null;
    paintUndo();
  }

  let undoRemaining = 0;
  let undoStartedAt = 0;
  let undoWired = false;

  function armUndo(ms) {
    if (undoTimer) clearTimeout(undoTimer);
    undoRemaining = ms;
    undoStartedAt = Date.now();
    undoTimer = setTimeout(() => {
      undoTimer = null;
      undoState = null;
      paintUndo();
    }, ms);
  }

  /** Reading it, or reaching for Undo, holds the bar; leaving resumes with the
   *  time it had left rather than restarting. */
  function holdUndo() {
    if (!undoTimer) return;
    clearTimeout(undoTimer);
    undoTimer = null;
    undoRemaining = Math.max(0, undoRemaining - (Date.now() - undoStartedAt));
  }

  function releaseUndo() {
    if (!undoState || undoTimer) return;
    if (undoRemaining <= 0) {
      undoState = null;
      paintUndo();
      return;
    }
    armUndo(undoRemaining);
  }

  function startUndo(task) {
    undoState = { id: task.id, title: task.title };
    paintUndo();
    if (els.undo && !undoWired) {
      undoWired = true;
      els.undo.addEventListener("pointerenter", holdUndo);
      els.undo.addEventListener("pointerleave", releaseUndo);
      els.undo.addEventListener("focusin", holdUndo);
      els.undo.addEventListener("focusout", (event) => {
        if (!els.undo.contains(event.relatedTarget)) releaseUndo();
      });
    }
    armUndo(UNDO_MS);
  }

  /** Completing is the same write the planner's checkbox makes, so the two views
   *  cannot disagree; the offer to take it back is this panel's own, because
   *  this is where a mis-tick happens. */
  function completeTask(taskId, snapshot) {
    if (!bridge || typeof bridge.complete !== "function") return;
    const task = snapshot.tasks.find((item) => item.id === taskId);
    if (!task) return;
    const wasDone = task.status === "done";
    if (!bridge.complete(taskId)) {
      render(true);
      return;
    }
    if (wasDone) clearUndo();
    else startUndo(task);
  }

  function undoNow() {
    if (!undoState) return;
    const id = undoState.id;
    if (bridge?.complete(id)) clearUndo();
  }


  /** The capture grammar (3.4, rebuilt in 3.7): `25m` is the estimate,
   *  `@subject` files the task under a subject the page knows. Two tokens,
   *  because the field is one field — anything more would be a form, and a form
   *  is the drawer's job. The estimate still ends at whitespace, so "Chapter 5m"
   *  is a title and "Read 25m" is a task with an estimate.
   *
   *  `@` cannot work that way: half the page's subjects are two words
   *  ("Computer Science", "English Language"), and a token that stopped at the
   *  first space filed the task under "Computer" and left "Science" in its
   *  title. So the subject asks the page's own list instead — longest name
   *  first, and a prefix that only one subject could be is enough, which is
   *  what makes `@comp` resolve while it is still being typed. */
  function subjectList() {
    try {
      return bridge && typeof bridge.subjects === "function"
        ? bridge.subjects() || []
        : [];
    } catch (error) {
      return [];
    }
  }

  function longestFirst() {
    return subjectList()
      .slice()
      .sort((a, b) => String(b).length - String(a).length);
  }

  /** What the text after an `@` names: the subject, and how much text it used.
   *  The length matters because the rest of that text is the task's title. */
  function resolveSubject(tail) {
    const text = String(tail || "");
    const lower = text.toLowerCase();
    const named = longestFirst().find((name) => {
      const word = String(name).toLowerCase();
      if (!word || !lower.startsWith(word)) return false;
      const next = lower.charAt(word.length);
      return next === "" || /\s/.test(next);
    });
    if (named) return { subject: named, length: String(named).length };
    const typed = (lower.match(/^[\w-]+/) || [""])[0];
    if (!typed) return { subject: "", length: 0 };
    const prefix = subjectList().filter((name) =>
      String(name).toLowerCase().startsWith(typed),
    );
    if (prefix.length === 1) return { subject: prefix[0], length: typed.length };
    /* No match, or too many to guess: keep what was typed rather than dropping
       it — a subject the page does not know is still the user's word for it. */
    return { subject: text.slice(0, typed.length), length: typed.length };
  }

  function parseCapture(raw) {
    const text = String(raw || "");
    let estimate = "";
    const estimateMatch = text.match(/\b\d+(?:\.\d+)?\s?(?:hrs?|h|mins?|m)\b/i);
    if (estimateMatch) {
      estimate = estimateMatch[0].replace(/\s+/g, "").toLowerCase();
    }
    let rest = estimateMatch ? text.replace(estimateMatch[0], " ") : text;
    let subject = "";
    const at = rest.lastIndexOf("@");
    if (at !== -1) {
      const resolved = resolveSubject(rest.slice(at + 1));
      subject = resolved.subject;
      rest = rest.slice(0, at) + " " + rest.slice(at + 1 + resolved.length);
    }
    const title = rest.replace(/\s+/g, " ").trim();
    return { title, estimate, subject };
  }

  function paintChips() {
    if (!els.chips) return;
    const parsed = parseCapture(els.addInput ? els.addInput.value : "");
    const chips = [];
    if (parsed.estimate) chips.push(parsed.estimate);
    if (parsed.subject) chips.push(`@${parsed.subject}`);
    else if (parsed.title && bridge?.currentSubject()) chips.push(`Subject: ${bridge.currentSubject()}`);
    els.chips.innerHTML = "";
    els.chips.hidden = !chips.length;
    chips.forEach((text) => {
      const chip = document.createElement("span");
      chip.className = "tools-chip";
      chip.textContent = text;
      els.chips.appendChild(chip);
    });
  }


  let suggestIndex = -1;

  /** The `@` the caret is inside: the token runs from it to the caret, spaces
   *  included, because a subject may be two words. */
  function caretSubject() {
    if (!els.addInput) return null;
    const value = els.addInput.value;
    const caret = els.addInput.selectionStart;
    if (typeof caret !== "number") return null;
    const before = value.slice(0, caret);
    const at = before.lastIndexOf("@");
    if (at === -1) return null;
    const query = before.slice(at + 1);
    /* A token that is already a subject is done being chosen: the list stays
       shut so Enter adds the task instead of completing the same name again. */
    const settled = query.trim().toLowerCase();
    const complete =
      settled &&
      subjectList().some((name) => String(name).toLowerCase() === settled);
    if (complete && (/\s$/.test(query) || caret === value.length)) return null;
    return { at, query };
  }

  function subjectMatches(query) {
    const pool = subjectList();
    const needle = String(query || "").trim().toLowerCase();
    if (!needle) return pool.slice(0, 6);
    return pool
      .filter((name) => String(name).toLowerCase().includes(needle))
      .slice(0, 6);
  }

  function applySubject(name) {
    if (!els.addInput || !name) return;
    const value = els.addInput.value;
    const caret =
      typeof els.addInput.selectionStart === "number"
        ? els.addInput.selectionStart
        : value.length;
    const at = value.slice(0, caret).lastIndexOf("@");
    if (at === -1) return;
    const insert = `@${name} `;
    els.addInput.value = value.slice(0, at) + insert + value.slice(caret);
    els.addInput.focus({ preventScroll: true });
    els.addInput.setSelectionRange(at + insert.length, at + insert.length);
    suggestIndex = -1;
    paintAdd();
    paintChips();
    paintSuggest();
  }

  function paintSuggest() {
    if (!els.suggest) return;
    const spot = caretSubject();
    const matches = spot ? subjectMatches(spot.query) : [];
    els.suggest.innerHTML = "";
    if (!matches.length) {
      els.suggest.hidden = true;
      suggestIndex = -1;
      return;
    }
    suggestIndex = Math.min(suggestIndex, matches.length - 1);
    matches.forEach((name, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className =
        "tools-suggest-btn" + (index === suggestIndex ? " is-active" : "");
      button.dataset.subject = name;
      button.textContent = name;
      /* pointerdown, not click: a click moves focus out of the field first, and
         the caret the token is filled at would be gone. */
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        applySubject(name);
      });
      els.suggest.appendChild(button);
    });
    els.suggest.hidden = false;
  }

  function paintAdd() {
    if (!els.addBtn) return;
    const parsed = parseCapture(els.addInput ? els.addInput.value : "");
    const ready = Boolean(parsed.title);
    els.addBtn.disabled = !ready;
    els.addBtn.title = ready ? "Add task" : "Type a title first";
  }

  function markAdded() {
    if (!lastAddedId || !els.taskList) return;
    const id =
      typeof CSS !== "undefined" && CSS.escape ? CSS.escape(lastAddedId) : lastAddedId;
    const row = els.taskList.querySelector(`.tools-task[data-task-id="${id}"]`);
    lastAddedId = null;
    if (!row) return;
    row.classList.add("is-new");
    if (typeof row.scrollIntoView === "function") {
      row.scrollIntoView({ block: "nearest" });
    }
    if (addFlashTimer) clearTimeout(addFlashTimer);
    addFlashTimer = setTimeout(() => {
      addFlashTimer = null;
      row.classList.remove("is-new");
    }, 1600);
  }

  function focusKey() {
    const active = document.activeElement;
    if (!active || !els.body || !els.body.contains(active)) return null;
    const action = active.dataset ? active.dataset.action : null;
    if (!action) return null;
    return { action, taskId: active.dataset.taskId || null };
  }

  function restoreFocus(key) {
    if (!key) return;
    const id =
      key.taskId && typeof CSS !== "undefined" && CSS.escape
        ? CSS.escape(key.taskId)
        : key.taskId;
    const selector = id
      ? `[data-action="${key.action}"][data-task-id="${id}"]`
      : `[data-action="${key.action}"]`;
    const next = els.body.querySelector(selector);
    if (next) next.focus({ preventScroll: true });
  }

  function currentSnapshot() {
    if (!bridge) return null;
    try {
      return bridge.snapshot();
    } catch (error) {
      /* A broken bridge must not take the column down with it. */
      return null;
    }
  }

  /** Redraws from one snapshot. `force` is for the panel's own view state —
   *  which drawer is open — because that is not part of what timer.js sends and
   *  so cannot change the signature. */
  function render(force) {
    if (!els.body) return;
    const snapshot = currentSnapshot();
    if (!snapshot) return;
    StudyToday.refresh(snapshot);
    const signature = JSON.stringify(snapshot);
    if (!force && signature === lastSignature) return;
    lastSignature = signature;
    const focus = focusKey();
    paintTasks(snapshot);
    paintToday(snapshot);
    paintGoals(snapshot);
    paintNow(snapshot);
    paintDone(snapshot);
    markAdded();
    restoreFocus(focus);
  }


  function audioState() {
    if (!bridge || typeof bridge.audio !== "function") return null;
    try {
      return bridge.audio();
    } catch (error) {
      return null;
    }
  }

  function soundById(id) {
    return catalogue().find((sound) => sound.id === id) || null;
  }

  function currentSound(audio) {
    if (!audio || audio.source === "none") return null;
    if (audio.source === "file") return soundById("file");
    if (audio.source === "ambience") {
      return soundById(`ambience:${audio.ambience}`);
    }
    return soundById(`noise:${audio.noise}`) || soundById("noise:brown");
  }

  function currentName(audio) {
    const sound = currentSound(audio);
    if (!sound) return "Choose a sound";
    if (sound.file) return audio.fileName || "My file";
    return sound.name;
  }

  function paintVolume(value) {
    if (!els.volume) return;
    const percent = `${Math.round(Number(value))}%`;
    els.volume.value = String(value);
    els.volume.style.setProperty("--sound-volume", percent);
    els.volume.setAttribute("aria-valuetext", `${value} percent`);
    if (els.volumeValue) els.volumeValue.textContent = percent;
  }

  function paintSound() {
    const audio = audioState();
    if (!audio) {
      if (els.soundSection) els.soundSection.hidden = true;
      return;
    }
    if (els.soundSection) els.soundSection.hidden = false;

    if (els.pickName) els.pickName.textContent = currentName(audio);
    /* One dot in the strip carries the whole state (3.4): on means a sound is
       running, off means one is chosen but paused. The control's label says
       which, so the state is never colour alone. */
    if (els.column) els.column.classList.toggle("is-sound-on", Boolean(audio.playing));
    if (els.pickBtn) {
      const named = audio.source === "none" ? "Sound" : `Sound: ${currentName(audio)}`;
      els.pickBtn.setAttribute(
        "aria-label",
        audio.playing ? `${named}, playing` : named,
      );
    }
    paintVolume(audio.volume);
    if (els.playBtn) {
      const playing = Boolean(audio.playing);
      els.playBtn.setAttribute("aria-pressed", playing ? "true" : "false");
      const label = playing
        ? "Pause ambient sound"
        : audio.source === "none"
          ? "Choose a sound"
          : "Play ambient sound";
      els.playBtn.setAttribute("aria-label", label);
      els.playBtn.title =
        audio.source === "none" ? "Pick a sound first" : playing ? "Pause" : "Play";
      els.playBtn.classList.toggle("is-playing", playing);
      els.playBtn.classList.toggle("is-off", audio.source === "none");
    }

    const signature = JSON.stringify([
      audio.enabled,
      audio.source,
      audio.noise,
      audio.volume,
      audio.playing,
      audio.phase,
      audio.fileName,
      audio.hasFile,
      audio.ambience,
      audio.failure,
      audio.mute,
    ]);
    if (signature === lastAudioSignature) return;
    lastAudioSignature = signature;
    if (document.body.contains(els.libList)) renderLibrary();
  }

  function paintStatus(audio) {
    if (!els.status) return;
    if (!audio) {
      els.status.textContent = "";
      return;
    }
    if (audio.failure) {
      els.status.textContent = audio.failure;
      els.status.classList.add("is-error");
      return;
    }
    els.status.classList.remove("is-error");
    /* Nothing chosen yet: the row is already at rest and the play button says
       what to do, so the status line stays empty rather than repeating it. */
    if (audio.source === "none") {
      els.status.textContent = "";
      return;
    }
    /* One rule since 2.7: it plays when the play control says so, block or no
       block, so the line reports the control rather than the timer. */
    if (audio.playing) {
      els.status.textContent = `Playing · ${currentName(audio)}`;
    } else if (audio.enabled) {
      els.status.textContent = "Ready — press play.";
    } else {
      els.status.textContent = "Off.";
    }
  }

  function libraryOpen() {
    return Boolean(els.library && !els.library.hidden);
  }

  /** Whether Escape belongs to something else that is up. The selector list is
   *  the set of surfaces the overlay stack in timer.js tracks, plus the notes
   *  widget, which is a floating panel rather than a dialog. */
  function otherSurfaceOpen(target) {
    if (
      document.querySelector(
        '[class*="modal"].open, #taskPopup.open, .confirm-backdrop, .task-link-menu.open, .patch-notes-popup.open, #notesWidget:not([hidden])',
      )
    ) {
      return true;
    }
    /* Typing somewhere else: the field owns its own Escape. The tray's own
       composer is handled in the capture listener, where its suggestions and
       draft are dismissed before the panel folds. */
    const typing =
      target && typeof target.closest === "function"
        ? target.closest(
            "input, textarea, select, [contenteditable=''], [contenteditable='true']",
          )
        : null;
    return Boolean(typing && (!els.column || !els.column.contains(typing)));
  }

  function libraryItem(sound, audio) {
    const row = document.createElement("div");
    row.className = "sound-lib-row";

    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "sound-lib-item";
    pick.dataset.soundId = sound.id;
    const active = currentSound(audio) && currentSound(audio).id === sound.id;
    /* A pressed button, not an option (2.8): there is no listbox and no arrow
       keys, so `aria-selected` would describe a widget this is not. */
    pick.setAttribute("aria-pressed", active ? "true" : "false");
    if (active) pick.classList.add("is-active");

    const name = document.createElement("span");
    name.className = "sound-lib-name";
    name.textContent = sound.file && audio?.hasFile
      ? audio.fileName || sound.name
      : sound.name;
    if (active) {
      const mark = document.createElement("span");
      mark.className = "sound-lib-mark";
      mark.setAttribute("aria-hidden", "true");
      mark.innerHTML = CHECK_GLYPH;
      pick.appendChild(mark);
    }
    pick.appendChild(name);
    row.appendChild(pick);

    if (sound.file) {
      const upload = document.createElement("button");
      upload.type = "button";
      upload.className = "sound-lib-star";
      const label = audio?.hasFile ? "Replace audio file" : "Upload audio file";
      upload.setAttribute("aria-label", label);
      upload.title = label;
      upload.innerHTML = '<svg class="uo-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
      upload.addEventListener("click", () => els.fileInput?.click());
      row.appendChild(upload);
      return row;
    }

    const star = document.createElement("button");
    star.type = "button";
    star.className = "sound-lib-star";
    star.dataset.favouriteId = sound.id;
    const fav = favourites.indexOf(sound.id) >= 0;
    star.setAttribute("aria-pressed", fav ? "true" : "false");
    star.setAttribute("aria-label", `${fav ? "Remove" : "Add"} ${sound.name} ${fav ? "from" : "to"} favourites`);
    star.title = fav ? "Remove from favourites" : "Add to favourites";
    if (fav) star.classList.add("is-on");
    star.innerHTML =
      '<svg class="uo-icon" viewBox="0 0 24 24" fill="' +
      (fav ? "currentColor" : "none") +
      '" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="m12 4 2.4 5.2 5.6.7-4.1 3.9 1.1 5.6L12 16.7 6.9 19.4 8 14.1 3.9 9.9l5.6-.7z"/></svg>';
    row.appendChild(star);
    return row;
  }

  function renderLibrary() {
    if (!els.libList) return;
    const audio = audioState();
    const term = search.trim().toLowerCase();
    const matches = catalogue().filter((sound) => {
      if (!term) return true;
      const name = sound.file && audio?.hasFile ? audio.fileName || sound.name : sound.name;
      return (
        name.toLowerCase().includes(term) ||
        sound.category.toLowerCase().includes(term)
      );
    });

    els.libList.innerHTML = "";
    if (!matches.length) {
      const empty = document.createElement("p");
      empty.className = "sound-lib-empty";
      empty.textContent = `No sound called “${search.trim()}”.`;
      els.libList.appendChild(empty);
      return;
    }

    const pinned = matches.filter((sound) => favourites.indexOf(sound.id) >= 0);
    const groups = [];
    if (pinned.length) groups.push({ label: "Favourites", items: pinned });
    CATEGORY_ORDER.forEach((category) => {
      const items = matches.filter(
        (sound) =>
          sound.category === category && favourites.indexOf(sound.id) < 0,
      );
      if (items.length) groups.push({ label: category, items });
    });

    groups.forEach((group) => {
      const heading = document.createElement("p");
      heading.className = "sound-lib-label";
      heading.textContent = group.label;
      els.libList.appendChild(heading);
      group.items.forEach((sound) =>
        els.libList.appendChild(libraryItem(sound, audio)),
      );
    });
  }

  function openLibrary() {
    if (!els.library || !els.pickBtn) return;
    search = "";
    if (els.search) els.search.value = "";
    els.library.hidden = false;
    els.pickBtn.setAttribute("aria-expanded", "true");
    renderLibrary();
    if (!MEDIA.matches) els.playBtn?.focus({ preventScroll: true });
  }

  function closeLibrary(options) {
    const opts = options || {};
    if (!els.library) return;
    els.library.hidden = true;
    if (els.pickBtn) {
      els.pickBtn.setAttribute("aria-expanded", "false");
      if (opts.returnFocus) els.pickBtn.focus({ preventScroll: true });
    }
  }

  function pickSound(id) {
    const sound = soundById(id);
    if (!sound || !bridge) return;
    if (sound.ambience) {
      if (typeof bridge.audioPickAmbience === "function") {
        bridge.audioPickAmbience(sound.ambience);
      }
    } else if (sound.file) {
      if (typeof bridge.audioPickFile === "function") bridge.audioPickFile();
    } else if (typeof bridge.audioPick === "function") {
      bridge.audioPick(sound.noise);
    }
    paintSound();
    paintStatus(audioState());
    if (libraryOpen()) els.playBtn?.focus({ preventScroll: true });
  }


  /* Hover activation has hysteresis: crossing the few pixels between the tab
     and the tray must not count as leaving. The leave is scheduled, and any
     enter cancels it. */
  const UNPEEK_DELAY = 220;
  let unpeekTimer = null;

  function cancelUnpeek() {
    if (unpeekTimer) {
      clearTimeout(unpeekTimer);
      unpeekTimer = null;
    }
  }

  function peek(on) {
    if (!els.column || MEDIA.matches) return;
    cancelUnpeek();
    if (!state.collapsed) {
      els.column.classList.remove("is-peeking");
      return;
    }
    els.column.classList.toggle("is-peeking", on);
    /* Nothing invisible may hold focus or a tab stop. */
    els.column.inert = !on;
  }

  function paint() {
    document.body.classList.toggle("tools-on", state.enabled);
    document.body.classList.toggle("tools-collapsed", state.enabled && state.collapsed);
    if (els.column) {
      els.column.hidden = !state.enabled;
      els.column.classList.toggle("is-collapsed", state.collapsed);
      /* Only the desktop tray leaves the page. The folded phone card still
         offers its header and reopen button. */
      els.column.inert = state.collapsed && !MEDIA.matches &&
        !els.column.classList.contains("is-peeking");
    }
    if (els.body) els.body.hidden = false;
    if (els.collapseBtn) {
      els.collapseBtn.setAttribute(
        "aria-expanded",
        state.collapsed ? "false" : "true",
      );
      els.collapseBtn.setAttribute(
        "aria-label",
        state.collapsed ? "Show study tools" : "Minimise study tools",
      );
    }
    if (els.tab) els.tab.setAttribute("aria-expanded", state.collapsed ? "false" : "true");
    paintTrayKeyHints();
    const toggle = el("studyPanelEnableToggle");
    if (toggle) toggle.checked = state.enabled;
    if (!state.enabled && libraryOpen()) closeLibrary();
  }

  function setEnabled(next) {
    const wanted = Boolean(next);
    if (wanted === state.enabled) return;
    state.enabled = wanted;
    save();
    paint();
  }

  function setCollapsed(next) {
    const wanted = Boolean(next);
    if (wanted === state.collapsed) return;
    const hadFocus = els.column && els.column.contains(document.activeElement);
    state.collapsed = wanted;
    if (wanted && libraryOpen()) closeLibrary();
    if (els.column) els.column.classList.remove("is-peeking");
    cancelUnpeek();
    save();
    paint();
    if (!wanted || hadFocus) {
      const nextFocus = wanted && !MEDIA.matches ? els.tab : els.collapseBtn;
      nextFocus?.focus({ preventScroll: true });
    }
  }

  function toggle() {
    setCollapsed(!state.collapsed);
    return !state.collapsed;
  }


  function paintTrayKeyHints() {
    const hint = bridge?.focus?.keyHint?.("tools") || "";
    if (els.collapseBtn) {
      els.collapseBtn.title = (state.collapsed ? "Show" : "Minimise") + " study tools" + hint;
    }
    if (els.tab) {
      els.tab.title = "Study tools" + hint;
      els.tab.setAttribute("aria-label", "Show study tools" + hint);
    }
  }

  function paintFooter() {
    const focusBtn = els.focusBtn;
    if (!focusBtn) return;
    const on = Boolean(
      bridge && bridge.focus && typeof bridge.focus.isOn === "function"
        ? bridge.focus.isOn()
        : false,
    );
    focusBtn.setAttribute("aria-pressed", on ? "true" : "false");
    focusBtn.classList.toggle("active", on);
    focusBtn.title = (on ? "Exit" : "Enter") + " focus mode" + (bridge?.focus?.keyHint?.("df") || "");
  }

  function applyEnabledFromSettings() {
    load();
    paint();
  }


  function wireViews() {
    const tabs = [...els.body.querySelectorAll(".tools-view-tabs [role=tab]")];
    function select(index) {
      tabs.forEach((tab, position) => {
        const active = index === position;
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
        el(tab.getAttribute("aria-controls")).hidden = !active;
      });
      if (tabs[index].id === "studyTodayTab") StudyToday.refresh(currentSnapshot());
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => select(index));
      tab.addEventListener("keydown", (event) => {
        const keys = {
          ArrowLeft: (index - 1 + tabs.length) % tabs.length,
          ArrowRight: (index + 1) % tabs.length,
          Home: 0,
          End: tabs.length - 1,
        };
        if (!Object.hasOwn(keys, event.key)) return;
        event.preventDefault();
        const next = keys[event.key];
        select(next);
        tabs[next].focus();
      });
    });
  }

  function wire() {
    wireViews();
    if (els.column) {
      els.column.addEventListener("click", (event) => {
        if (event.target.closest("#studyCollapseBtn")) {
          if (libraryOpen()) closeLibrary();
          setCollapsed(!state.collapsed);
          return;
        }

        const fav = event.target.closest("[data-favourite-id]");
        if (fav) {
          const id = fav.dataset.favouriteId;
          const index = favourites.indexOf(id);
          if (index >= 0) favourites.splice(index, 1);
          else favourites.push(id);
          saveFavourites();
          renderLibrary();
          els.libList.querySelector(`[data-favourite-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
          return;
        }

        const sound = event.target.closest("[data-sound-id]");
        if (sound) {
          pickSound(sound.dataset.soundId);
          return;
        }

        if (event.target.closest("#studyDoneBtn")) {
          const snapshot = currentSnapshot();
          if (snapshot && snapshot.linkedId) {
            completeTask(snapshot.linkedId, snapshot);
          }
          return;
        }
        if (event.target.closest("#studyUndoBtn")) {
          undoNow();
          return;
        }

        const weekRow = event.target.closest("[data-goal-subject]");
        if (weekRow) {
          openTargetForm(weekRow.dataset.goalSubject);
          return;
        }

        const action = event.target.closest("[data-action]");
        if (!action || !bridge) return;
        const name = action.dataset.action;
        const taskId = action.dataset.taskId;
        if (name === "start") {
          bridge.start(taskId);
          return;
        }
        if (name === "link") {
          /* One press does both jobs: file the block under this task and open
             its drawer. Pressing the same row again closes the drawer and
             leaves the link alone — the link is state, the drawer is a view. */
          openTaskId = openTaskId === taskId ? null : taskId;
          bridge.link(taskId);
          render(true);
          return;
        }
        if (name === "complete") {
          const snapshot = currentSnapshot();
          if (snapshot) completeTask(taskId, snapshot);
        }
      });
    }

    if (els.examAddBtn) els.examAddBtn.addEventListener("click", openExamForm);
    if (els.examEditBtn) els.examEditBtn.addEventListener("click", openExamForm);
    el("studyExamCancelBtn")?.addEventListener("click", () => {
      closeExamForm();
      (goalPlan().exam ? els.examEditBtn : els.examAddBtn)?.focus();
    });
    if (els.examDateInput) {
      els.examDateInput.addEventListener("input", paintExamForm);
      els.examDateInput.addEventListener("change", paintExamForm);
    }
    els.examInput?.addEventListener("input", paintExamForm);
    els.examEvent?.addEventListener("change", applyExamEvent);
    if (els.examForm) {
      els.examForm.addEventListener("submit", (event) => {
        event.preventDefault();
        saveExam();
      });
    }
    if (els.examClearBtn) {
      els.examClearBtn.addEventListener("click", () => {
        if (!bridge?.setExam(null)) return;
        closeExamForm();
        render(true);
        els.examAddBtn?.focus({ preventScroll: true });
      });
    }
    if (els.weekAddBtn) {
      els.weekAddBtn.addEventListener("click", () => {
        if (els.targetForm && !els.targetForm.hidden) closeTargetForm();
        else openTargetForm(null);
      });
    }
    if (els.targetForm) {
      els.targetForm.addEventListener("submit", (event) => {
        event.preventDefault();
        saveTarget();
      });
    }
    if (els.targetCancelBtn) {
      els.targetCancelBtn.addEventListener("click", () => {
        closeTargetForm();
        els.weekAddBtn?.focus();
      });
    }
    els.targetSubject?.addEventListener("change", paintTargetForm);
    if (els.targetClearBtn) {
      els.targetClearBtn.addEventListener("click", () => {
        if (!els.targetSubject || !bridge?.setTarget(els.targetSubject.value, 0)) return;
        closeTargetForm();
        render(true);
      });
    }

    if (els.addForm) {
      els.addForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const parsed = parseCapture(els.addInput ? els.addInput.value : "");
        if (!parsed.title || !bridge || typeof bridge.addTaskTitle !== "function") {
          if (els.addInput) els.addInput.focus({ preventScroll: true });
          return;
        }
        /* The estimate and the `@` subject are fields of the same record, so
           they go out with the title in one call rather than as a second kind
           of add. Anything the tokens did not set falls back in timer.js to the
           page's subject and an empty estimate. */
        const id = bridge.addTaskTitle(parsed.title, {
          estimate: parsed.estimate,
          subject: parsed.subject,
        });
        if (!id) return;
        if (els.addInput) {
          els.addInput.value = "";
          /* Focus stays in the field: three readings in a row is the normal
             case, and it should not need three clicks. */
          els.addInput.focus({ preventScroll: true });
        }
        paintAdd();
        paintChips();
        paintSuggest();
        lastAddedId = id;
        render();
      });
    }

    if (els.addInput) {
      els.addInput.addEventListener("input", () => {
        paintAdd();
        paintChips();
        paintSuggest();
      });
      ["click", "keyup"].forEach((type) => {
        els.addInput.addEventListener(type, (event) => {
          if (event.key && event.key.indexOf("Arrow") === 0) return;
          /* Escape is a dismissal, not a caret move: repainting on its keyup
             would immediately reopen the list the keydown just shut. */
          if (event.key === "Escape") return;
          paintSuggest();
        });
      });
      els.addInput.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          /* Escape shuts the list before it clears the field: closing a list is
             not throwing away a line. */
          if (els.suggest && !els.suggest.hidden) {
            event.preventDefault();
            event.stopPropagation();
            els.suggest.hidden = true;
            suggestIndex = -1;
            return;
          }
          if (els.addInput.value) {
            event.preventDefault();
            event.stopPropagation();
            els.addInput.value = "";
            paintAdd();
            paintChips();
          }
          return;
        }
        if (!els.suggest || els.suggest.hidden) return;
        const choices = Array.from(
          els.suggest.querySelectorAll(".tools-suggest-btn"),
        );
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          suggestIndex = (suggestIndex + step + choices.length) % choices.length;
          choices.forEach((choice, index) => {
            choice.classList.toggle("is-active", index === suggestIndex);
          });
          return;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          const pick = choices[suggestIndex >= 0 ? suggestIndex : 0];
          if (pick) applySubject(pick.dataset.subject);
        }
      });
    }


    if (els.playBtn) {
      els.playBtn.addEventListener("click", () => {
        if (!bridge) return;
        const audio = audioState();
        if (!audio || audio.source === "none") {
          openLibrary();
          return;
        }
        if (typeof bridge.audioToggle === "function") bridge.audioToggle();
        paintSound();
        paintStatus(audioState());
      });
    }

    if (els.tab) {
      els.tab.addEventListener("pointerenter", () => peek(true));
      els.tab.addEventListener("pointerleave", () => peek(false));
      /* Focus does not peek. Collapsing hands focus to this tab, and a panel
         that slides open because it just received focus is a panel that cannot
         be closed; keyboard users get the same result with Enter, a click or
         `T`. */
      els.tab.addEventListener("click", () => setCollapsed(false));
      els.tab.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && state.collapsed) peek(false);
      });
    }
    if (els.column) {
      els.column.addEventListener("pointerenter", () => {
        if (state.collapsed) cancelUnpeek();
      });
      els.column.addEventListener("pointerleave", () => {
        if (!state.collapsed) return;
        cancelUnpeek();
        unpeekTimer = setTimeout(() => {
          unpeekTimer = null;
          if (state.collapsed && !els.column.contains(document.activeElement)) peek(false);
        }, UNPEEK_DELAY);
      });
      els.column.addEventListener("focusout", (event) => {
        if (!state.collapsed) return;
        const next = event.relatedTarget;
        if (next && (els.column.contains(next) || next === els.tab)) return;
        peek(false);
      });
    }

    /* Start focus works without a task: the timer can run unlinked, and the
       chip above is how a task joins mid-block. */
    if (els.startBtn) {
      els.startBtn.addEventListener("click", () => {
        if (!bridge || typeof bridge.start !== "function") return;
        const snapshot = currentSnapshot();
        bridge.start(snapshot && snapshot.linkedId ? snapshot.linkedId : null);
      });
    }

    if (els.focusBtn) {
      els.focusBtn.addEventListener("click", () => {
        if (!bridge || !bridge.focus) return;
        bridge.focus.setOn(!bridge.focus.isOn());
        paintFooter();
      });
    }

    if (els.pickBtn) {
      els.pickBtn.addEventListener("click", () => {
        if (libraryOpen()) closeLibrary({ returnFocus: true });
        else openLibrary();
      });
    }
    el("soundLibraryClose")?.addEventListener("click", () => closeLibrary({ returnFocus: true }));
    if (els.search) {
      els.search.addEventListener("input", () => {
        search = els.search.value;
        renderLibrary();
      });
    }
    if (els.volume) {
      els.volume.addEventListener("input", () => {
        if (bridge && typeof bridge.audioVolume === "function") {
          bridge.audioVolume(els.volume.value);
        }
        paintVolume(els.volume.value);
      });
    }
    if (els.fileInput) {
      els.fileInput.addEventListener("change", () => {
        const file = els.fileInput.files && els.fileInput.files[0];
        if (!file) return;
        if (bridge && typeof bridge.audioLoadFile === "function") {
          bridge.audioLoadFile(file);
        }
        els.fileInput.value = "";
      });
    }

    document.addEventListener("pointerdown", (event) => {
      if (!libraryOpen()) return;
      if (els.column?.contains(event.target)) return;
      closeLibrary();
    });

    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") return;
        if (event.defaultPrevented) return;
        if (event.target.closest?.("#notesWidget")) return;
        if (libraryOpen()) {
          event.preventDefault();
          closeLibrary({ returnFocus: true });
          return;
        }
        if (otherSurfaceOpen(event.target)) return;
        /* Escape closes the tray (2.7): the panel's own way out for anyone who
           never learns `T`, and the same key that closes everything else on the
           page. Whatever is on top keeps it first, so one press never closes
           two things. */
        /* An open goals form is a surface of its own: one Escape puts the form
           away and leaves the tray standing. */
        if (goalFormOpen()) {
          event.preventDefault();
          closeGoalForms();
          return;
        }
        /* The composer owns Escape while it has something to dismiss: the
           subject suggestions first, then the draft. This capture listener
           runs before the field's own keydown, so without this guard the tray
           would fold first and the field would never see the key. Once the
           field is empty and the list is shut, the key falls through to fold
           the panel as usual. */
        if (
          els.addInput &&
          event.target === els.addInput &&
          ((els.suggest && !els.suggest.hidden) || els.addInput.value)
        ) {
          return;
        }
        if (state.collapsed) return;
        event.preventDefault();
        setCollapsed(true);
      },
      /* Capture: the link menu is closed by the overlay stack in timer.js on
         the same press, so by the bubble phase there is nothing left to see and
         the tray would fold behind a menu the user just dismissed. */
      true,
    );

    if (typeof MEDIA.addEventListener === "function") {
      MEDIA.addEventListener("change", () => {
        if (MEDIA.matches) {
          cancelUnpeek();
          els.column?.classList.remove("is-peeking");
        } else closeLibrary();
        paint();
      });
    }

    const enableToggle = el("studyPanelEnableToggle");
    if (enableToggle) {
      enableToggle.addEventListener("change", () =>
        setEnabled(enableToggle.checked),
      );
    }
  }

  return {
    /** Called once from timer.js, after the DOM exists. `supplied` is the
     *  task/session/audio side of the page — see the call site for the exact
     *  contract. */
    init(supplied) {
      els.column = el("studyTools");
      if (!els.column) return this;
      els.body = el("studyToolsBody");
      els.collapseBtn = el("studyCollapseBtn");
      els.taskList = el("studyTaskList");
      els.doneList = el("studyDoneList");
      els.doneGroup = el("studyDoneGroup");
      els.doneCount = el("studyDoneCount");
      els.count = el("studyTaskCount");
      els.today = el("studyToday");
      els.nowFigure = el("studyNowFigure");
      els.doneBtn = el("studyDoneBtn");
      els.startBtn = el("studyStartBtn");
      els.undo = el("studyUndo");
      els.undoBtn = el("studyUndoBtn");
      els.undoText = el("studyUndoText");
      els.examRow = el("studyExamRow");
      els.examEmpty = el("studyExamEmpty");
      els.examName = el("studyExamName");
      els.examDate = el("studyExamDate");
      els.examFigure = el("studyExamFigure");
      els.examAddBtn = el("studyExamAddBtn");
      els.examEditBtn = el("studyExamEditBtn");
      els.examForm = el("studyExamForm");
      els.examInput = el("studyExamInput");
      els.examEvent = el("studyExamEvent");
      els.examDateLabel = el("studyExamDateLabel");
      els.examDateInput = el("studyExamDateInput");
      els.examSaveBtn = el("studyExamSaveBtn");
      els.examClearBtn = el("studyExamClearBtn");
      els.weekList = el("studyWeekList");
      els.weekEmpty = el("studyWeekEmpty");
      els.weekAddBtn = el("studyWeekAddBtn");
      els.targetForm = el("studyTargetForm");
      els.targetSubject = el("studyTargetSubject");
      els.targetHours = el("studyTargetHours");
      els.targetClearBtn = el("studyTargetClearBtn");
      els.targetCancelBtn = el("studyTargetCancelBtn");
      els.addForm = el("studyAddForm");
      els.addInput = el("studyAddInput");
      els.addBtn = el("studyAddBtn");
      els.chips = el("studyAddChips");
      els.suggest = el("studyAddSuggest");
      els.soundSection = el("studyAudioSection");
      els.playBtn = el("soundPlayBtn");
      els.pickBtn = el("soundPickBtn");
      els.pickName = el("soundPickName");
      els.volume = el("soundVolume");
      els.volumeValue = el("soundVolumeValue");
      els.library = el("soundLibrary");
      els.libList = el("soundLibList");
      els.search = el("soundSearch");
      els.status = el("audioStatus");
      els.fileInput = el("audioFileInput");
      els.focusBtn = el("studyFocusBtn");
      els.tab = el("studyTab");
      bridge = supplied || null;

      load();
      if (!started) {
        wire();
        started = true;
      }
      paint();
      paintFooter();
      paintSound();
      paintStatus(audioState());
      paintChips();
      paintSuggest();
      paintUndo();
      render();
      /* From the second frame on, the gutter may animate. The first paint is
         the page's own layout, not a transition from a zero gutter. */
      window.requestAnimationFrame(() => document.body.classList.add("tools-ready"));
      return this;
    },

    /** Re-reads the page's task and session state and redraws if it changed. */
    refresh() {
      render();
    },

    refreshCapture: paintChips,

    refreshExamEvents() {
      if (els.examForm && !els.examForm.hidden) fillExamEvents(els.examEvent.value);
    },

    /** Called when Settings opens, so its switch shows the stored value. */
    refreshControls() {
      applyEnabledFromSettings();
      paintFooter();
    },

    /** DF can also be toggled by its key or from Settings, so the footer's own
     *  switch is repainted from the same state rather than from the click. */
    refreshFocus() {
      paintFooter();
      paintTrayKeyHints();
    },

    refreshAudio() {
      paintSound();
      paintStatus(audioState());
    },

    isEnabled() {
      return state.enabled;
    },
    isOpen() {
      return state.enabled && !state.collapsed;
    },
    setEnabled,
    setCollapsed,
    toggle,
    state() {
      return { ...state };
    },
    sounds() {
      return SOUNDS.map((sound) => ({ ...sound }));
    },
    favourites() {
      return favourites.slice();
    },
  };
})();
