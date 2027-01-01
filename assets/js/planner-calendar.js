const PlannerCalendar = (() => {
  "use strict";

  const KEY = "pomoraCalendarEvents";
  const GOOGLE_MOVES = "pomoraGoogleCalendarMoves";
  const OUTLOOK_MOVES = "pomoraOutlookCalendarMoves";
  const LAYOUT_KEY = "pomoraCalendarLayout";
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
  const TITLE_MAX = 140;
  const SUBJECT_MAX = 80;
  /* Fixed, named event colours. They are stored as their value, not their
     name, so a renamed palette entry can never repaint an old event. */
  const COLORS = [
    { name: "Rose", value: "#e11d48" },
    { name: "Amber", value: "#f59e0b" },
    { name: "Emerald", value: "#10b981" },
    { name: "Sky", value: "#0ea5e9" },
    { name: "Violet", value: "#8b5cf6" },
    { name: "Slate", value: "#64748b" },
  ];
  const COLOR_BY_VALUE = new Map(COLORS.map((entry) => [entry.value, entry.value]));
  const NEUTRAL_COLOR = "#64748b";

  let els = null;
  let cursor = null; // first of the visible month, at noon
  let selectedDay = ""; // "" means the agenda is in Upcoming mode
  let editingId = null;
  let editingEvent = null;
  let googleAttempt = null;
  let googleBusy = false;
  let editorOpener = null;
  let editorCardScroll = 0;
  let expandedId = "";
  let download = null;
  let confirmDialog = null;
  let onRange = null;
  let subjectSource = null;
  let planning = null;
  let google = null;
  let providerAdapters = {};
  let colorForSubject = () => "#64748b";
  let ready = false;
  const providers = new Map();


  const pad = (value) => String(value).padStart(2, "0");

  function dayISO(date) {
    return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  /** Noon local, so DST can never move a day. */
  function parseDay(value) {
    const match = ISO.exec(String(value || ""));
    if (!match) return null;
    const date = new Date(`${value}T12:00:00`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function cleanDate(value) {
    const text = String(value == null ? "" : value).trim();
    const date = parseDay(text);
    return date && dayISO(date) === text ? text : "";
  }

  function todayISO() {
    return dayISO(new Date());
  }

  function isEditing() {
    return Boolean(els && els.editor && !els.editor.hidden);
  }

  /** The date a new event should open on. A selected day wins; otherwise the
   *  visible month decides, so the editor can never show a day from the month
   *  the user just navigated away from. */
  function defaultEditorDay() {
    if (selectedDay) return selectedDay;
    if (!cursor) return todayISO();
    const today = parseDay(todayISO());
    if (
      today &&
      today.getFullYear() === cursor.getFullYear() &&
      today.getMonth() === cursor.getMonth()
    ) {
      return todayISO();
    }
    return dayISO(cursor);
  }

  function visible(node) {
    return Boolean(
      node &&
        node.isConnected &&
        node.getClientRects().length &&
        !node.closest("[inert]"),
    );
  }

  function addDays(value, amount) {
    const date = parseDay(value);
    if (!date) return "";
    date.setDate(date.getDate() + amount);
    return dayISO(date);
  }

  function monthStart(value) {
    const date = parseDay(value) || new Date();
    date.setDate(1);
    date.setHours(12, 0, 0, 0);
    return date;
  }

  function daysBetween(from, to) {
    const a = parseDay(from);
    const b = parseDay(to);
    if (!a || !b) return 0;
    return Math.round((b - a) / 86400000);
  }

  function hhmm(date) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }


  function newId() {
    return `ev_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  }

  function cleanTitle(value) {
    return String(value == null ? "" : value)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, TITLE_MAX);
  }

  function cleanSubject(value) {
    return String(value == null ? "" : value)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, SUBJECT_MAX);
  }

  function cleanColor(value) {
    return COLOR_BY_VALUE.get(String(value == null ? "" : value).trim().toLowerCase()) || "";
  }

  /** One local record, or null when it has no title or no real date. End is
   *  only meaningful beside a start, and a non-positive span is dropped rather
   *  than stored as an event that ends before it begins. */
  function cleanEvent(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const date = cleanDate(source.date);
    const title = cleanTitle(source.title);
    if (!date || !title) return null;
    let start = TIME.test(String(source.start || "")) ? String(source.start) : "";
    let end = TIME.test(String(source.end || "")) ? String(source.end) : "";
    if (!start) end = "";
    if (start && end && end <= start) end = "";
    const reminder =
      source.reminder === "day" || source.reminder === "1day"
        ? source.reminder
        : "none";
    return {
      id: String(source.id || newId()),
      title,
      date,
      start,
      end,
      subject: cleanSubject(source.subject),
      color: cleanColor(source.color),
      reminder,
      ...(typeof source.sourceId === "string" && source.sourceId
        ? { sourceId: source.sourceId.slice(0, 80) }
        : {}),
      ...(typeof source.sourceUid === "string" && source.sourceUid
        ? { sourceUid: source.sourceUid.slice(0, 200) }
        : {}),
      updatedAt: Number(source.updatedAt) || 0,
    };
  }

  function copy(event) {
    return { ...event };
  }

  function loadLocal() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(raw) ? raw.map(cleanEvent).filter(Boolean) : null;
    } catch {
      return null;
    }
  }

  function saveLocal(list) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }

  /** A provider record → the same shape the view paints.
   *  `start` may be a Date or an ISO string; `date` wins when given, so an
   *  all-day provider event is never re-derived through a timezone. */
  function externalEvent(raw, providerId, label) {
    const source = raw && typeof raw === "object" ? raw : {};
    const start = source.start ? new Date(source.start) : null;
    const date =
      cleanDate(source.date) ||
      (start && !Number.isNaN(start.getTime()) ? dayISO(start) : "");
    const title = cleanTitle(source.title || source.summary);
    if (!date || !title) return null;
    const allDay = source.allDay === true || !start || Number.isNaN(start.getTime());
    let endTime = "";
    if (!allDay && source.end) {
      const end = new Date(source.end);
      if (!Number.isNaN(end.getTime()) && dayISO(end) === date) endTime = hhmm(end);
    }
    return {
      id: `ext:${providerId}:${String(source.id || `${date}-${title}`)}`,
      title,
      date,
      start: allDay ? "" : hhmm(start),
      end: endTime,
      subject: cleanSubject(source.subject),
      color: typeof source.color === "string" ? source.color : "",
      reminder:
        source.reminder === "day" || source.reminder === "1day"
          ? source.reminder
          : "none",
      updatedAt: 0,
      source: providerId,
      sourceLabel: String(label || providerId),
      readOnly: true,
      ...(source.providerRef ? { providerRef: source.providerRef } : {}),
      ...(providerId === "google" && source.google ? { google: source.google } : {}),
    };
  }

  /* The canonical provider reference every external event carries:
     `{ provider, accountId, calendarId, eventId, version, label,
     canManage, canMoveLocal, url, schedule, start, end }`. Google
     events also keep their legacy `google` ref until the editor flows
     move over; synthesized here for any path that only set that. */
  function providerRefOf(event) {
    if (event?.providerRef) return event.providerRef;
    if (event?.google) {
      const ref = event.google;
      return {
        provider: "google",
        accountId: ref.accountId,
        calendarId: ref.calendarId,
        eventId: ref.eventId,
        version: ref.etag,
        label: ref.label,
        canManage: ref.canManage,
        canMoveLocal: ref.canMoveLocal,
        url: ref.url,
        schedule: ref.schedule,
        start: ref.start,
        end: ref.end,
      };
    }
    return null;
  }

  function adapterFor(event) {
    const ref = providerRefOf(event);
    return ref ? providerAdapters[ref.provider] || null : null;
  }

  function providerDisplayName(provider, fallback) {
    if (provider === "google") return "Google Calendar";
    if (provider === "outlook") return "Outlook";
    return String(fallback || provider || "Calendar");
  }

  function providerShortName(provider) {
    if (provider === "google") return "Google";
    if (provider === "outlook") return "Outlook";
    return providerDisplayName(provider);
  }

  /* Destination select values: Google calendar ids stay raw (existing
     behavior/tests); other providers are prefixed so one select can
     offer every connected provider's writable calendars. */
  function destinationValue(provider, calendarId) {
    return provider === "google" ? calendarId : `${provider}:${encodeURIComponent(calendarId)}`;
  }

  function parseDestination(value) {
    if (!value) return { provider: null, calendarId: "" };
    const known = ["outlook"];
    for (const provider of known) {
      if (value.startsWith(provider + ":")) {
        return { provider, calendarId: decodeURIComponent(value.slice(provider.length + 1)) };
      }
    }
    return { provider: "google", calendarId: value };
  }

  function movesKeyFor(provider) {
    return provider === "outlook" ? OUTLOOK_MOVES : GOOGLE_MOVES;
  }

  function adapterRefFor(event, ref) {
    return ref.provider === "google" && event?.google ? event.google : ref;
  }

  function showRemoteAccess(adapter, provider) {
    if (!els?.googleAccess) return;
    els.googleAccess.textContent = `Reconnect ${providerShortName(provider)} editing`;
    els.googleAccess.hidden = adapter?.canWrite ? adapter.canWrite() : true;
  }

  function providerEvents() {
    const out = [];
    providers.forEach((entry) => out.push(...entry.events.map(copy)));
    return out;
  }

  function allEvents() {
    const examId = planning?.examEventId();
    const local = (loadLocal() || []).map((event) => ({
      ...event,
      kind: event.id === examId ? "exam" : "local",
    }));
    const deadlines = [];
    for (const task of planning?.tasks() || []) {
      const date = cleanDate(task.dueDate);
      if (!date) continue;
      deadlines.push({
        id: `task:${task.id}`,
        taskId: task.id,
        title: cleanTitle(task.title) || "Untitled",
        subject: cleanSubject(task.subject),
        date,
        start: "",
        kind: "task",
        done: task.status === "done",
      });
    }
    return [
      ...local,
      ...deadlines,
      ...providerEvents().map((event) => ({ ...event, kind: "external" })),
    ];
  }

  /** Manual colour wins; otherwise the event inherits its subject's existing
   *  ink; an untagged event still gets a visible neutral marker. */
  function resolveEventColor(event) {
    if (event.color) return event.color;
    if (event.subject) return colorForSubject(event.subject);
    return NEUTRAL_COLOR;
  }

  function setProviderEvents(id, label, list) {
    const providerId = String(id || "").trim();
    if (!providerId) return [];
    const events = (Array.isArray(list) ? list : [])
      .map((raw) => externalEvent(raw, providerId, label))
      .filter(Boolean);
    providers.set(providerId, {
      label: String(label || providerId),
      events,
    });
    refreshPlanning();
    planning?.providerChanged?.();
    return events.map(copy);
  }

  function clearProvider(id) {
    const providerId = String(id || "").trim();
    if (!providerId) return false;
    const had = providers.delete(providerId);
    if (had) {
      refreshPlanning();
      planning?.providerChanged?.();
    }
    return had;
  }


  const longDay = (iso, withYear = true) => {
    const date = parseDay(iso);
    return date
      ? date.toLocaleDateString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: withYear ? "numeric" : undefined,
        })
      : "";
  };

  const dayMonth = (iso) => {
    const date = parseDay(iso);
    return date
      ? date.toLocaleDateString("en-GB", { day: "numeric", month: "long" })
      : "";
  };

  const agendaHeading = (iso, today) =>
    iso === today ? `Today, ${dayMonth(iso)}` : longDay(iso);

  const shortDay = (iso) => {
    const date = parseDay(iso);
    return date
      ? date.toLocaleDateString("en-GB", {
          weekday: "short",
          day: "numeric",
          month: "short",
        })
      : "";
  };

  const monthLabel = (date) =>
    date.toLocaleDateString("en-GB", { month: "long", year: "numeric" });

  function relativeDay(iso) {
    const days = daysBetween(todayISO(), iso);
    if (days === 0) return "Today";
    if (days === 1) return "Tomorrow";
    if (days === -1) return "Yesterday";
    return "";
  }

  function timeLabel(event) {
    if (!event.start) return "All day";
    return event.end ? `${event.start}–${event.end}` : event.start;
  }

  function reminderLabel(value) {
    if (value === "day") return "Reminder on the day";
    if (value === "1day") return "Reminder 1 day before";
    return "";
  }


  function gridStart() {
    const start = new Date(cursor);
    /* Monday first: the week card and the weekly targets already start on
       Monday, so the calendar's columns must too. */
    const offset = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - offset);
    return start;
  }

  function eventsByDay(events) {
    const map = new Map();
    events.forEach((event) => {
      if (!map.has(event.date)) map.set(event.date, []);
      map.get(event.date).push(event);
    });
    map.forEach((list) => {
      list.sort((a, b) => {
        if (a.start !== b.start) return (a.start || "00:00") < (b.start || "00:00") ? -1 : 1;
        return a.title.localeCompare(b.title);
      });
    });
    return map;
  }

  function countLabel(entries) {
    if (!entries.length) return "no events or deadlines";
    const count = (kind) => entries.filter((entry) => entry.kind === kind).length;
    const label = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
    const tasks = count("task");
    const events = entries.length - tasks;
    const exams = count("exam");
    const external = count("external");
    const kinds = [exams && label(exams, "exam"), external && label(external, "external event")]
      .filter(Boolean).join(" and ");
    return [
      events && label(events, "event") + (kinds ? `, including ${kinds}` : ""),
      tasks && label(tasks, "task deadline"),
    ].filter(Boolean).join(", ");
  }

  function paintMonth(byDay, today) {
    if (!els.grid) return;
    els.grid.textContent = "";
    const start = gridStart();
    const fragment = document.createDocumentFragment();
    const month = cursor.getMonth();
    let row = null;

    for (let index = 0; index < 42; index += 1) {
      if (index % 7 === 0) {
        row = document.createElement("div");
        row.className = "cal-week";
        row.setAttribute("role", "row");
        fragment.appendChild(row);
      }
      const date = new Date(start);
      date.setDate(date.getDate() + index);
      const iso = dayISO(date);
      const events = byDay.get(iso) || [];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "cal-day";
      button.dataset.day = iso;
      /* A date is a cell in a grid, not a toggle: `aria-pressed` made a
         screen reader announce every day as a checkbox it could switch. The
         selected state is `aria-selected`, and the button still handles
         Enter and Space itself. */
      button.setAttribute("role", "gridcell");
      if (date.getMonth() !== month) button.classList.add("is-outside");
      if (iso === today) button.classList.add("is-today");
      if (iso === selectedDay) button.classList.add("is-selected");
      if (events.length) button.classList.add("has-events");
      button.setAttribute("aria-selected", iso === selectedDay ? "true" : "false");
      if (iso === today) button.setAttribute("aria-current", "date");
      button.setAttribute(
        "aria-label",
        `${longDay(iso)}${iso === today ? ", today" : ""} — ${countLabel(events)}`,
      );
      button.tabIndex = -1;

      const number = document.createElement("span");
      number.className = "cal-day-num";
      number.textContent = String(date.getDate());
      button.appendChild(number);

      if (iso === today) {
        const flag = document.createElement("span");
        flag.className = "cal-day-today";
        flag.setAttribute("aria-hidden", "true");
        flag.textContent = "Today";
        button.appendChild(flag);
      }

      if (events.length) {
        /* Every event gets a dot in agenda order; `fitDayDots` hides the tail
           and leaves a reserved `+N` when the row is too narrow for all of
           them. The cell's accessible name still carries the exact count. */
        const dots = document.createElement("span");
        dots.className = "cal-day-dots";
        dots.setAttribute("aria-hidden", "true");
        events.forEach((event) => {
          const dot = document.createElement("span");
          dot.className = "cal-day-dot";
          dot.dataset.eventId = event.id;
          dot.dataset.kind = event.kind;
          dot.style.setProperty("--event-color", resolveEventColor(event));
          dots.appendChild(dot);
        });
        const more = document.createElement("span");
        more.className = "cal-day-count";
        more.hidden = true;
        dots.appendChild(more);
        button.appendChild(dots);
      }

      row.appendChild(button);
    }

    els.grid.appendChild(fragment);

    const preferred = [selectedDay, today, dayISO(cursor)].find(
      (iso) => iso && els.grid.querySelector(`[data-day="${iso}"]`),
    );
    if (preferred) {
      const cell = els.grid.querySelector(`[data-day="${preferred}"]`);
      if (cell) cell.tabIndex = 0;
    }
    fitDayDots();
  }

  /** Measure the real cell width after paint. The count is laid out before the
   *  dots are trimmed, so it always has room and its number stays accurate. */
  function fitDayDots() {
    if (!els || !els.grid) return;
    els.grid.querySelectorAll(".cal-day-dots").forEach((row) => {
      const dots = [...row.querySelectorAll(".cal-day-dot")];
      const count = row.querySelector(".cal-day-count");
      if (!dots.length || !count) return;
      dots.forEach((dot) => {
        dot.hidden = false;
      });
      count.hidden = true;

      const width = row.clientWidth;
      const gap = parseFloat(getComputedStyle(row).columnGap) || 5;
      const dotWidth = dots[0].offsetWidth || 5;
      const allWidth = dots.length * dotWidth + (dots.length - 1) * gap;
      if (width <= 0 || allWidth <= width) return;

      count.hidden = false;
      let visible = 0;
      const maxFit = Math.min(dots.length - 1, Math.floor((width + gap) / (dotWidth + gap)));
      for (let fit = maxFit; fit >= 0; fit -= 1) {
        count.textContent = `+${dots.length - fit}`;
        const needed =
          fit * dotWidth +
          Math.max(0, fit - 1) * gap +
          (fit ? gap : 0) +
          count.offsetWidth;
        if (needed <= width) {
          visible = fit;
          break;
        }
      }
      count.textContent = `+${dots.length - visible}`;
      dots.forEach((dot, index) => {
        dot.hidden = index >= visible;
      });
    });
  }

  function paintMonthLabel() {
    if (els.monthLabel) els.monthLabel.textContent = monthLabel(cursor);
  }


  function canManageEvent(event) {
    if (!event.readOnly) return true;
    const ref = providerRefOf(event);
    return Boolean(ref && adapterFor(event)?.canManage?.(ref));
  }

  function eventAction(event, action, label, danger = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = danger ? "cal-ev-btn is-danger" : "cal-ev-btn";
    button.dataset.act = action;
    button.dataset.id = event.id;
    button.textContent = label;
    button.setAttribute("aria-label", label + " " + event.title);
    return button;
  }

  function canCopyToLocal(event) {
    const ref = providerRefOf(event);
    return ref?.canManage && ref.schedule?.date === ref.schedule?.endDate &&
      (!event.start || (event.end && event.end > event.start));
  }

  function canMoveToLocal(event) {
    const ref = providerRefOf(event);
    return Boolean(navigator.locks && ref?.canMoveLocal && adapterFor(event)?.canManage?.(ref));
  }

  function eventRow(event) {
    const task = event.kind === "task";
    const expanded = !task && expandedId === event.id;
    const item = document.createElement("li");
    item.className = "cal-event";
    item.dataset.eventId = event.id;
    item.dataset.kind = event.kind;
    if (event.readOnly) item.classList.add("is-external");
    if (expanded) item.classList.add("is-expanded");
    if (event.subject) {
      item.classList.add("has-subject");
    }
    item.style.setProperty("--event-color", resolveEventColor(event));

    const head = document.createElement("button");
    head.type = "button";
    head.className = "cal-event-head";
    head.dataset.act = task ? "open-task" : "toggle";
    head.dataset.id = event.id;
    if (task) {
      const subject = event.subject ? `, ${event.subject}` : "";
      head.setAttribute("aria-label", `Open task ${event.title}${subject}, ${event.done ? "done" : "open"}`);
    } else head.setAttribute("aria-expanded", String(expanded));

    const time = document.createElement("span");
    time.className = "cal-event-time";
    time.textContent = task ? "Due" : timeLabel(event);
    head.appendChild(time);

    const titleLine = document.createElement("span");
    titleLine.className = "cal-event-titleline";
    const dot = document.createElement("span");
    dot.className = "cal-event-dot";
    dot.dataset.eventId = event.id;
    dot.dataset.kind = event.kind;
    dot.style.setProperty("--event-color", resolveEventColor(event));
    dot.setAttribute("aria-hidden", "true");
    titleLine.appendChild(dot);
    const title = document.createElement("span");
    title.className = "cal-event-title";
    title.textContent = event.title;
    titleLine.appendChild(title);
    head.appendChild(titleLine);

    const when = document.createElement("span");
    when.className = "cal-event-meta";
    if (event.subject) {
      const subject = document.createElement("span");
      subject.className = "cal-event-subject";
      subject.textContent = event.subject;
      when.appendChild(subject);
    }
    const source = document.createElement("span");
    source.className = "cal-source";
    if (task) source.textContent = event.done ? "Task · Done" : "Task · Open";
    else if (event.kind === "exam") source.textContent = "Exam";
    else if (providerRefOf(event)) {
      const ref = providerRefOf(event);
      const adapter = adapterFor(event);
      const access = adapter?.calendarAccess
        ? adapter.calendarAccess(ref.calendarId)
        : ref.canManage
          ? "Can edit"
          : "Read-only calendar";
      source.textContent = `${providerDisplayName(ref.provider, event.sourceLabel)} · ${ref.label || event.sourceLabel} · ${!ref.canManage && access === "Can edit" ? "View only in Pomora" : access}`;
    }
    else source.textContent = event.sourceLabel || "Local event";
    when.appendChild(source);
    head.appendChild(when);

    const chevron = document.createElement("span");
    chevron.className = "cal-event-chevron";
    chevron.setAttribute("aria-hidden", "true");
    chevron.textContent = task ? "›" : "⌄";
    head.appendChild(chevron);
    item.appendChild(head);
    if (task) return item;

    const detail = document.createElement("div");
    detail.className = "cal-event-detail";
    if (!expanded) detail.hidden = true;

    const reminder = reminderLabel(event.reminder);
    if (reminder) {
      const facts = document.createElement("p");
      facts.className = "cal-event-facts";
      facts.textContent = reminder;
      detail.appendChild(facts);
    }
    const ref = providerRefOf(event);
    if (ref?.schedule?.endDate && ref.schedule.endDate !== event.date) {
      const duration = document.createElement("p");
      duration.className = "cal-event-facts";
      duration.textContent = `Through ${longDay(ref.schedule.endDate)}${ref.schedule.end ? ` at ${ref.schedule.end}` : ""}`;
      detail.appendChild(duration);
    }

    const acts = document.createElement("div");
    acts.className = "cal-event-acts";

    const primary = document.createElement("div");
    primary.className = "cal-event-acts-main";
    if (canManageEvent(event)) primary.appendChild(eventAction(event, "edit", "Edit"));
    if (canCopyToLocal(event)) primary.appendChild(eventAction(event, "copy", "Copy to Pomora"));
    if (canMoveToLocal(event)) primary.appendChild(eventAction(event, "move-local", "Move to Pomora"));
    if (ref?.url) {
      const link = document.createElement("a");
      link.className = "cal-ev-btn";
      link.dataset.act = ref.provider === "google" ? "google-link" : "provider-link";
      link.href = ref.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = `Open in ${ref.provider === "google" ? "Google" : providerDisplayName(ref.provider, event.sourceLabel)}`;
      primary.appendChild(link);
    }
    if (primary.childElementCount) acts.appendChild(primary);

    if (ref && !ref.canManage) {
      const info = document.createElement("p");
      info.className = "cal-event-facts";
      info.textContent = `Manage recurring events, invitations and special events in ${providerDisplayName(ref.provider, event.sourceLabel)}.`;
      detail.appendChild(info);
    }

    const foot = document.createElement("div");
    foot.className = "cal-event-acts-foot";
    const utility = document.createElement("div");
    utility.className = "cal-event-acts-utility";

    const helpId = `cal-ics-help-${event.id.replace(/[^a-z0-9_-]/gi, "-")}`;
    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "cal-ev-btn is-quiet";
    exportBtn.dataset.act = "ics";
    exportBtn.dataset.id = event.id;
    exportBtn.textContent = "Download .ics";
    exportBtn.setAttribute("aria-describedby", helpId);
    exportBtn.setAttribute(
      "aria-label",
      `Add ${event.title} to a calendar (downloads an .ics file)`,
    );
    utility.appendChild(exportBtn);

    const help = document.createElement("span");
    help.className = "cal-event-ics-note";
    help.id = helpId;
    help.textContent = "Import this one-time copy into your calendar app. Confirm any alert there.";
    utility.appendChild(help);
    foot.appendChild(utility);

    if (canManageEvent(event)) {
      const remove = eventAction(event, "delete", "Delete", true);
      remove.classList.add("cal-event-delete");
      foot.appendChild(remove);
    }
    acts.appendChild(foot);
    detail.appendChild(acts);
    item.appendChild(detail);
    return item;
  }

  function paintAgenda(byDay, today) {
    if (!els.agendaList) return;
    els.agendaList.textContent = "";
    const dayMode = Boolean(selectedDay);

    if (els.agendaTitle) {
      els.agendaTitle.textContent = dayMode
        ? agendaHeading(selectedDay, today)
        : "Upcoming";
    }
    els.agendaFrom.hidden = dayMode;
    if (!dayMode) els.agendaFrom.textContent = `From ${longDay(today, false)}`;
    if (els.backBtn) els.backBtn.hidden = !dayMode;
    if (els.jump) els.jump.value = selectedDay || "";
    if (els.addBtn) {
      els.addBtn.setAttribute(
        "aria-label",
        dayMode ? `Add event on ${agendaHeading(selectedDay, today)}` : "Add event",
      );
    }

    if (dayMode) {
      const events = byDay.get(selectedDay) || [];
      if (!events.length) {
        const empty = document.createElement("p");
        empty.className = "cal-empty";
        empty.textContent = "No events or task deadlines on this day.";
        els.agendaList.appendChild(empty);
        return;
      }
      const list = document.createElement("ul");
      list.className = "cal-events";
      events.forEach((event) => list.appendChild(eventRow(event)));
      els.agendaList.appendChild(list);
      return;
    }

    const groups = [...byDay.keys()]
      .filter((day) => day >= today)
      .sort()
      .map((day) => ({ day, events: byDay.get(day) }))
      .filter((group) => group.events.length);

    if (!groups.length) {
      const empty = document.createElement("p");
      empty.className = "cal-empty";
      empty.textContent = "No upcoming events or task deadlines.";
      els.agendaList.appendChild(empty);
      return;
    }

    groups.forEach((group) => {
      const section = document.createElement("section");
      section.className = "cal-day-group";

      const head = document.createElement("p");
      head.className = "cal-day-head";
      const date = document.createElement("span");
      date.className = "cal-day-name";
      date.textContent = shortDay(group.day);
      head.appendChild(date);
      const relative = relativeDay(group.day);
      if (relative) {
        const tag = document.createElement("span");
        tag.className = "cal-day-rel";
        tag.textContent = relative;
        head.appendChild(tag);
      }
      section.appendChild(head);

      const list = document.createElement("ul");
      list.className = "cal-events";
      group.events.forEach((event) => list.appendChild(eventRow(event)));
      section.appendChild(list);
      els.agendaList.appendChild(section);
    });
  }


  /* Native date/time pickers draw their icons in the scheme's ink. A custom
     light theme sets --th-surface to a pale colour but the document stays on
     the dark scheme, so the calendar asks for the matching scheme locally. */
  function syncColorScheme() {
    if (!els || !els.calendar) return;
    const raw = getComputedStyle(document.documentElement)
      .getPropertyValue("--th-surface")
      .trim();
    let hex = raw.replace("#", "");
    if (hex.length === 3) hex = [...hex].map((part) => part + part).join("");
    let light = false;
    if (/^[0-9a-f]{6}$/i.test(hex)) {
      const rgb = [0, 2, 4].map((start) => parseInt(hex.slice(start, start + 2), 16));
      light = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 140;
    }
    els.calendar.style.colorScheme = light ? "light" : "dark";
  }

  function render() {
    if (!ready) return;
    syncColorScheme();
    if (!cursor) cursor = monthStart(todayISO());
    const today = todayISO();
    const byDay = eventsByDay(allEvents());
    paintMonthLabel();
    paintMonth(byDay, today);
    paintAgenda(byDay, today);
    if (onRange && !els.calendarPane.hidden) {
      const start = gridStart();
      const end = new Date(start);
      end.setDate(end.getDate() + 42);
      start.setHours(0, 0, 0, 0);
      end.setHours(0, 0, 0, 0);
      onRange(start, end);
    }
  }

  function refreshPlanning() {
    if (!ready || els.calendarPane.hidden || !els.card?.closest("#plannerModal.open")) return;
    const focused = document.activeElement;
    const row = focused?.closest("#calAgendaList .cal-event");
    const day = els.grid?.contains(focused) ? focused.dataset.day : "";
    render();
    if (row) {
      const replacement = els.agendaList.querySelector(
        `[data-kind="${row.dataset.kind}"][data-event-id="${CSS.escape(row.dataset.eventId)}"] [data-act="${focused.dataset.act}"]`,
      );
      (replacement || els.addBtn)?.focus({ preventScroll: true });
    } else if (day) {
      const cell = els.grid.querySelector(`[data-day="${day}"]`);
      if (cell) {
        els.grid.querySelector('[tabindex="0"]')?.setAttribute("tabindex", "-1");
        cell.tabIndex = 0;
        cell.focus({ preventScroll: true });
      }
    }
  }

  function selectDay(iso) {
    const day = cleanDate(iso);
    if (!day) return;
    selectedDay = day;
    cursor = monthStart(day);
    render();
    if (els.grid) {
      const cell = els.grid.querySelector(`[data-day="${day}"]`);
      if (cell) cell.focus({ preventScroll: true });
    }
  }

  function showUpcoming() {
    selectedDay = "";
    render();
    /* The Back control is hidden by the render that restores Upcoming, so the
       visible Add event action is the honest place for focus to land. */
    if (els.addBtn && visible(els.addBtn)) {
      els.addBtn.focus({ preventScroll: true });
    }
  }

  function goMonth(delta) {
    if (isEditing()) return;
    /* A month change means the day that was selected is no longer on the
       reading surface. Clear it with the month so the agenda returns to
       Upcoming and Add event cannot open on a stale date. */
    selectedDay = "";
    cursor.setMonth(cursor.getMonth() + delta);
    render();
  }

  function goToday() {
    if (isEditing()) return;
    const today = todayISO();
    selectedDay = today;
    cursor = monthStart(today);
    render();
    if (els.grid) {
      const cell = els.grid.querySelector(`[data-day="${today}"]`);
      if (cell) cell.focus({ preventScroll: true });
    }
  }


  function editorFocusables() {
    if (!els || !els.editor) return [];
    return Array.from(
      els.editor.querySelectorAll(
        'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((node) => !node.disabled && node.getClientRects().length);
  }

  function showError(message) {
    if (!els.error) return;
    els.error.textContent = message;
    els.error.hidden = false;
  }

  function paintEditorTimes() {
    if (!els || !els.allDay || !els.times) return;
    els.times.hidden = els.allDay.checked;
  }

  /** The editor offers the same subject list the clock and task form already
   *  use. A subject the event already carries is kept even if its last task was
   *  deleted, so opening and saving an old event cannot silently erase it. */
  function fillEditorSubjects(prefer) {
    if (!els || !els.subject) return;
    const seen = new Set();
    const pool = [];
    const add = (name) => {
      const text = cleanSubject(name);
      if (!text) return;
      const key = text.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      pool.push(text);
    };
    if (typeof subjectSource === "function") {
      try {
        (subjectSource() || []).forEach(add);
      } catch (error) {
        /* A broken source leaves the editor with No subject, never no field. */
      }
    }
    add(prefer);
    els.subject.textContent = "";
    const none = document.createElement("option");
    none.value = "";
    none.textContent = "No subject";
    els.subject.appendChild(none);
    pool.forEach((name) => {
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      els.subject.appendChild(option);
    });
    els.subject.value = cleanSubject(prefer);
  }

  /** Automatic is the empty value, so an older record and a deliberate reset
   *  both land on the same checked radio. */
  function setEditorColor(value) {
    if (!els || !els.colorInputs) return;
    const color = cleanColor(value);
    els.colorInputs.forEach((input) => {
      input.checked = input.value === color;
    });
  }

  function editorColor() {
    if (!els || !els.colorInputs) return "";
    const checked = els.colorInputs.find((input) => input.checked);
    return cleanColor(checked && checked.value);
  }

  /** While the editor is a dialog, the calendar around it must not be a live
   *  control surface. The month stays visible on a wide screen (it is the
   *  context for the date field); inert keeps pointer and keyboard input in
   *  the form without hiding that context. */
  function setBackgroundInert(on) {
    if (!els) return;
    [
      els.header,
      els.tabsWrap,
      els.desktopActions,
      ...els.tabs,
      els.toolbar,
      els.jumpWrap,
      els.monthwrap,
      els.agenda,
    ].forEach((node) => {
      if (!node) return;
      if (on) node.setAttribute("inert", "");
      else node.removeAttribute("inert");
    });
  }

  function canMoveToGoogle(event) {
    return Boolean(event && !event.readOnly && event.id !== planning?.examEventId() &&
      !event.subject && !event.color && event.reminder === "none" && navigator.locks);
  }

  function paintEditorDestination() {
    const dest = parseDestination(els.destination.value);
    const remote = Boolean(dest.provider);
    const short = dest.provider ? providerShortName(dest.provider) : "";
    const moving = remote && editingEvent && !providerRefOf(editingEvent);
    els.subject.closest("label").hidden = remote;
    els.colorInputs[0].closest(".cal-color-field").hidden = remote;
    els.reminder.closest(".cal-reminder-field").hidden = remote;
    els.endDateWrap.hidden = !remote;
    els.googleHelp.hidden = !remote;
    els.googleHelp.textContent = moving
      ? `Pomora removes the local event after ${short} saves it. Times use your device time zone.`
      : `Times are shown in ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`;
    els.saveBtn.textContent = moving ? `Move to ${short}` : remote ? `Save to ${short}` : "Save event";
  }

  function openEditor(event, opener) {
    if (!els.editor || isEditing() || googleBusy) return;
    editingId = event ? event.id : null;
    editingEvent = event;
    googleAttempt = null;
    editorOpener = opener || els.addBtn;
    const stacked = window.matchMedia("(max-width: 900px)").matches;
    const ref = providerRefOf(event);
    const schedule = ref?.schedule || event;
    els.heading.textContent = ref
      ? `Edit ${providerShortName(ref.provider)} event`
      : event
        ? "Edit event"
        : "Add event";
    els.title.value = event ? event.title : "";
    els.date.value = schedule?.date || defaultEditorDay();
    els.allDay.checked = !schedule?.start;
    els.start.value = schedule?.start || "";
    els.end.value = schedule?.end || "";
    els.endDate.value = ref && schedule.endDate !== schedule.date ? schedule.endDate : "";
    const remoteChoices = [];
    let defaultDestination = "";
    if (ref) {
      remoteChoices.push({
        value: destinationValue(ref.provider, ref.calendarId),
        label: `${providerShortName(ref.provider)} · ${ref.label}`,
      });
    } else if (!event || canMoveToGoogle(event)) {
      for (const [providerId, adapter] of Object.entries(providerAdapters)) {
        const preferred = !event ? adapter?.defaultChoice?.() : null;
        if (preferred && !defaultDestination) {
          defaultDestination = destinationValue(providerId, preferred.id);
        }
        for (const choice of adapter?.choices?.() || []) {
          remoteChoices.push({
            value: destinationValue(providerId, choice.id),
            label: `${providerShortName(providerId)} · ${choice.label}`,
          });
        }
      }
    }
    els.destination.replaceChildren(...(ref ? [] : [new Option("Local (Pomora)", "")]),
      ...remoteChoices.map(({ label, value }) => new Option(label, value)));
    if (ref) els.destination.value = destinationValue(ref.provider, ref.calendarId);
    else if (!event && defaultDestination) els.destination.value = defaultDestination;
    els.destination.disabled = Boolean(ref);
    els.destinationWrap.hidden = remoteChoices.length === 0;
    els.googleAccess.hidden = true;
    els.progress.hidden = true;
    els.progress.textContent = "";
    fillEditorSubjects(event ? event.subject : "");
    setEditorColor(event ? event.color : "");
    els.reminder.value = event ? event.reminder : "none";
    paintEditorTimes();
    paintEditorDestination();
    els.deleteBtn.hidden = !event;
    els.error.hidden = true;
    els.error.textContent = "";
    editorCardScroll = els.card ? els.card.scrollTop : 0;
    els.editor.hidden = false;
    if (els.calendar) els.calendar.classList.add("is-editing");
    if (els.addBtn) {
      els.addBtn.setAttribute(
        "aria-expanded",
        editorOpener === els.addBtn ? "true" : "false",
      );
    }
    if (els.calendars) els.calendars.open = false;
    setBackgroundInert(true);
    els.title.focus({ preventScroll: true });
    /* Stacked layouts replace the month and agenda entirely, so the form must
       start at the top of the card instead of inheriting the month's scroll. */
    if (stacked && els.card) els.card.scrollTop = 0;
  }

  function closeEditor(restoreFocus = true) {
    if (!els.editor) return;
    els.editor.hidden = true;
    if (els.calendar) els.calendar.classList.remove("is-editing");
    setBackgroundInert(false);
    if (els.addBtn) els.addBtn.setAttribute("aria-expanded", "false");
    editingId = null;
    editingEvent = null;
    googleAttempt = null;
    const opener = editorOpener;
    const targetScroll = editorCardScroll;
    editorOpener = null;
    editorCardScroll = 0;
    if (restoreFocus) {
      const target = visible(opener) ? opener : visible(els.addBtn) ? els.addBtn : null;
      if (target) target.focus({ preventScroll: true });
    }
    /* Focusing the opener can scroll the card to a row lower down. Put the
       card back where the editor opened, so closing it does not move the
       calendar under the pointer. On a phone the grid is hidden, so let focus
       bring the restored agenda into view instead. */
    if (els.card && window.matchMedia("(min-width: 641px)").matches) {
      els.card.scrollTop = targetScroll;
    }
  }

  async function cancelEditor() {
    if (googleBusy) return;
    if (googleAttempt?.body && confirmDialog) {
      const provider = googleAttempt.provider || "google";
      if (!await confirmDialog("Discard this draft?", "Discard draft", {
        detail: `${providerShortName(provider)} may already have saved this event. Refresh to check before creating a new one.`,
      })) return;
      void providerAdapters[provider]?.refresh?.(true);
    }
    closeEditor(true);
  }

  function focusSaved(id) {
    if (!id) {
      if (els.addBtn) els.addBtn.focus();
      return;
    }
    const row = els.agendaList
      ? els.agendaList.querySelector(`[data-act="edit"][data-id="${CSS.escape(id)}"]`)
      : null;
    if (row) {
      row.focus();
      return;
    }
    if (els.addBtn) els.addBtn.focus();
  }

  function showSaved(id, date) {
    const cardScroll = editorCardScroll;
    selectedDay = date;
    cursor = monthStart(date);
    expandedId = id;
    closeEditor(false);
    render();
    focusSaved(id);
    if (els.card && window.matchMedia("(min-width: 641px)").matches) {
      els.card.scrollTop = cardScroll;
    }
  }

  function setGoogleBusy(busy, message = "") {
    googleBusy = busy;
    els.formGrid.inert = busy;
    els.progress.hidden = !busy;
    els.progress.textContent = message;
    for (const button of [els.saveBtn, els.cancelBtn, els.deleteBtn, els.googleAccess]) {
      if (busy) button.setAttribute("aria-disabled", "true");
      else button.removeAttribute("aria-disabled");
    }
  }

  async function digest(value) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function moveToRemote(source, draft, attempt, adapter, short) {
    const movesKey = movesKeyFor(attempt.provider);
    return navigator.locks.request(movesKey, async () => {
      const matchingSource = (list) => canMoveToGoogle(source) && list?.some((entry) =>
        entry.id === source.id && JSON.stringify(entry) === JSON.stringify(cleanEvent(source)));
      if (!matchingSource(loadLocal())) throw new Error("The local event changed. Reopen it before moving it.");
      const sourceKey = await digest(source.id);
      const destination = await digest(JSON.stringify(
        attempt.provider === "google"
          ? [attempt.accountId, attempt.calendarId]
          : [attempt.provider, attempt.accountId, attempt.calendarId],
      ));
      attempt.eventId = "pomoramove" + sourceKey;
      const id = await adapter.create(draft, attempt, () => {
        if (!matchingSource(loadLocal())) throw new Error("The local event changed. Reopen it before moving it.");
        const moves = JSON.parse(localStorage.getItem(movesKey) || "{}");
        if (moves[sourceKey] && moves[sourceKey] !== destination) {
          throw new Error(`A move already started for this event. Retry with the original ${short} account and calendar.`);
        }
        if (moves[sourceKey]) return;
        // Pin the destination before writing so a reload or another tab cannot start a second transfer.
        moves[sourceKey] = destination;
        localStorage.setItem(movesKey, JSON.stringify(moves));
        return () => {
          delete moves[sourceKey];
          try { localStorage.setItem(movesKey, JSON.stringify(moves)); } catch { /* The pin remains safe. */ }
        };
      });
      const list = loadLocal();
      if (!matchingSource(list) || !saveLocal(list.filter((entry) => entry.id !== source.id))) {
        throw new Error(`${short} has a copy. Pomora kept the local event because it changed or couldn’t be saved.`);
      }
      // Keep the destination pin for this source ID in case a workspace backup restores it.
      planning?.eventsChanged();
      return id;
    });
  }

  async function transferToLocal(event, move) {
    const ref = providerRefOf(event);
    const adapter = adapterFor(event);
    const short = providerShortName(ref.provider);
    const id = (ref.provider === "outlook" ? "outlook-" : "google-") + await digest(
      JSON.stringify(
        ref.provider === "outlook"
          ? [ref.provider, ref.calendarId, ref.eventId]
          : [ref.calendarId, ref.eventId],
      ),
    );
    let alreadyCopied = false;
    const saveCopy = () => {
      const list = loadLocal();
      const existing = list?.find((entry) => entry.id === id);
      const copy = cleanEvent({ ...event, id, updatedAt: existing?.updatedAt ?? Date.now() });
      if (move && existing && JSON.stringify(existing) !== JSON.stringify(copy)) {
        throw new Error(`The local copy has changed. The ${short} original is still in place.`);
      }
      if (!list || !copy || (!existing && !saveLocal([...list, copy]))) {
        throw new Error("Pomora couldn’t save the local copy. Check browser storage and try again.");
      }
      alreadyCopied = Boolean(existing);
      if (!existing) planning?.eventsChanged();
      return existing || copy;
    };
    const record = move
      ? await navigator.locks.request(movesKeyFor(ref.provider), () => adapter.moveToLocal(adapterRefFor(event, ref), saveCopy))
      : saveCopy();
    showSaved(id, record.date);
    if (move) void adapter.refresh(true);
    window.PomoraNotice.show({
      message: move ? "Moved event to Pomora." : alreadyCopied ? "A local copy already exists." : "Saved a local copy.",
    });
  }

  /* .ics import: a preview first (duplicates and unrepresentable events
     are listed with reasons, never silently dropped), then one save
     through the same validated local store. Imported records carry
     provenance (`sourceId`/`sourceUid`) so re-importing the same file
     dedupes instead of duplicating. */
  let importState = null;

  const importWhenText = (candidate) =>
    candidate.allDay
      ? longDay(candidate.date, false)
      : `${longDay(candidate.date, false)} · ${candidate.start}–${candidate.end}`;

  function isDuplicateImport(candidate, local) {
    return local.some(
      (entry) =>
        (candidate.uid && entry.sourceUid === candidate.uid) ||
        (cleanTitle(entry.title) === cleanTitle(candidate.title) &&
          entry.date === candidate.date &&
          (entry.start || "") === (candidate.start || "")),
    );
  }

  function openImportPreview(parsed) {
    if (!els.importPanel || !els.importList) return;
    const local = loadLocal() || [];
    importState = { sourceId: parsed.sourceId, rows: [] };
    els.importList.replaceChildren();
    let importable = 0;
    const addRow = ({ title, when, reason, checked, disabled, uid, index }) => {
      const li = document.createElement("li");
      li.className = "cal-import-row";
      if (disabled) li.classList.add("is-skipped");
      li.dataset.uid = uid || "";
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = Boolean(checked);
      box.disabled = Boolean(disabled);
      if (index !== undefined) box.dataset.index = String(index);
      const text = document.createElement("span");
      text.className = "cal-import-text";
      const strong = document.createElement("strong");
      strong.textContent = title;
      const small = document.createElement("small");
      small.textContent = when;
      text.append(strong, small);
      label.append(box, text);
      if (reason) {
        const reasonEl = document.createElement("span");
        reasonEl.className = "cal-import-reason";
        reasonEl.textContent = reason;
        label.appendChild(reasonEl);
      }
      li.appendChild(label);
      els.importList.appendChild(li);
    };
    parsed.events.forEach((candidate, index) => {
      const duplicate = isDuplicateImport(candidate, local);
      if (!duplicate) importable++;
      importState.rows.push(candidate);
      addRow({
        title: candidate.title,
        when: importWhenText(candidate),
        reason: duplicate ? "Already in Pomora" : "",
        checked: !duplicate,
        disabled: duplicate,
        uid: candidate.uid,
        index,
      });
    });
    parsed.skipped.forEach((skipped) => {
      addRow({
        title: skipped.title || "Untitled event",
        when: "",
        reason: skipped.reason,
        checked: false,
        disabled: true,
        uid: skipped.uid || "",
      });
    });
    els.importSummary.textContent =
      `${importable} ready to import · ${parsed.skipped.length} skipped`;
    els.importError.hidden = true;
    els.importError.textContent = "";
    if (els.importRun) els.importRun.disabled = importable === 0;
    els.importPanel.hidden = false;
    if (els.calendar) els.calendar.classList.add("is-importing");
    if (els.calendars) els.calendars.open = false;
    setBackgroundInert(true);
    els.importTitle?.focus({ preventScroll: true });
  }

  function closeImportPreview(restoreFocus = true) {
    if (!els.importPanel) return;
    els.importPanel.hidden = true;
    if (els.calendar) els.calendar.classList.remove("is-importing");
    setBackgroundInert(false);
    if (els.importFile) els.importFile.value = "";
    importState = null;
    if (restoreFocus && els.importBtn && visible(els.importBtn)) {
      els.importBtn.focus({ preventScroll: true });
    }
  }

  function runImport() {
    if (!importState || !els.importList) return;
    const checked = [
      ...els.importList.querySelectorAll('input[type="checkbox"]:checked:not(:disabled)'),
    ]
      .map((box) => importState.rows[Number(box.dataset.index)])
      .filter(Boolean);
    if (!checked.length) return;
    const list = loadLocal();
    if (!list) {
      els.importError.textContent = "Saved events could not be read. Nothing was imported.";
      els.importError.hidden = false;
      return;
    }
    const knownUids = new Set(list.map((entry) => entry.sourceUid).filter(Boolean));
    const records = [];
    for (const candidate of checked) {
      if (candidate.uid && knownUids.has(candidate.uid)) continue;
      const record = cleanEvent({
        title: candidate.title,
        date: candidate.date,
        start: candidate.start,
        end: candidate.end,
        subject: "",
        color: "",
        reminder: candidate.reminder || "none",
        sourceId: importState.sourceId,
        sourceUid: candidate.uid || "",
        updatedAt: Date.now(),
      });
      if (record) {
        list.push(record);
        records.push(record);
        if (candidate.uid) knownUids.add(candidate.uid);
      }
    }
    if (!records.length) {
      els.importError.textContent = "Nothing new to import.";
      els.importError.hidden = false;
      return;
    }
    if (!saveLocal(list)) {
      els.importError.textContent = "Imported events could not be saved. Check that browser storage is available.";
      els.importError.hidden = false;
      return;
    }
    planning?.eventsChanged();
    const first = records[0];
    closeImportPreview(false);
    selectedDay = first.date;
    cursor = monthStart(first.date);
    expandedId = first.id;
    render();
    focusSaved(first.id);
    window.PomoraNotice?.show({
      message: `Imported ${records.length} event${records.length === 1 ? "" : "s"}.`,
    });
  }

  async function handleImportFile(file) {
    if (!file || !els.importStatus) return;
    els.importStatus.textContent = "";
    if (typeof PomoraIcsImport === "undefined") {
      els.importStatus.textContent = "Calendar import isn't available right now.";
      return;
    }
    if (file.size > PomoraIcsImport.MAX_FILE_BYTES) {
      els.importStatus.textContent = "That file is too large to import (5 MB maximum).";
      return;
    }
    let text;
    try {
      text = await file.text();
    } catch {
      els.importStatus.textContent = "That file couldn't be read.";
      return;
    }
    openImportPreview(PomoraIcsImport.parse(text));
  }

  async function submitRemote(draft) {
    const source = editingEvent;
    const ref = providerRefOf(source);
    const dest = parseDestination(els.destination.value);
    const provider = ref?.provider || dest.provider;
    const adapter = providerAdapters[provider] || null;
    const short = providerShortName(provider);
    const calendarId = dest.calendarId;
    if (!adapter) {
      showError(`${providerDisplayName(provider)} is not connected.`);
      return;
    }
    if (googleAttempt?.body &&
        (googleAttempt.calendarId !== calendarId || (googleAttempt.provider || "google") !== provider)) {
      showError(`Retry with the original calendar. ${short} may already have saved the previous draft.`);
      return;
    }
    const accountId = ref?.accountId || googleAttempt?.accountId || adapter.accountId?.();
    googleAttempt ||= { provider, eventId: "pomora" + crypto.randomUUID().replaceAll("-", ""), calendarId, accountId };
    if (!googleAttempt.body) {
      googleAttempt.provider = provider;
      googleAttempt.calendarId = calendarId;
      googleAttempt.accountId ||= accountId;
    }
    const attempt = googleAttempt;
    els.error.hidden = true;
    setGoogleBusy(true, source && !ref ? "Moving event…" : `Saving to ${short}…`);
    try {
      let id;
      if (ref) {
        await adapter.update(adapterRefFor(source, ref), draft, source.title);
        id = source.id;
      } else if (source) {
        if (els.subject.value || editorColor() || els.reminder.value !== "none") {
          throw new Error(`Remove the Pomora subject, color and reminder before moving this event to ${short}.`);
        }
        const chosen = els.destination.selectedOptions[0].textContent;
        if (!confirmDialog || !await confirmDialog("Move this local event?", `Move to ${short}`, {
          detail: `Pomora will save it in ${chosen} and then remove the local event.`,
          danger: false,
        })) return;
        id = await moveToRemote(source, draft, attempt, adapter, short);
      } else {
        id = await adapter.create(draft, attempt);
      }
      showSaved(id, draft.date);
      void adapter.refresh(true).then(() => {
        if (document.activeElement === els.addBtn && expandedId === id && selectedDay === draft.date) focusSaved(id);
      });
    } catch (error) {
      showError(error.message);
      showRemoteAccess(adapter, provider);
      if (source && !ref && attempt.body) void adapter.refresh(true);
    } finally {
      setGoogleBusy(false);
    }
  }

  function submitEditor(event) {
    event.preventDefault();
    if (!els.form || googleBusy) return;
    const title = cleanTitle(els.title.value);
    const date = cleanDate(els.date.value);
    const allDay = Boolean(els.allDay && els.allDay.checked);
    const start = allDay
      ? ""
      : TIME.test(els.start.value)
        ? els.start.value
        : "";
    const end = allDay
      ? ""
      : TIME.test(els.end.value)
        ? els.end.value
        : "";
    const reminder = els.reminder.value;
    const remote = Boolean(els.destination.value);

    if (!title) {
      showError("Give the event a name.");
      els.title.focus();
      return;
    }
    if (!date) {
      showError("Choose a date for the event.");
      els.date.focus();
      return;
    }
    if (!allDay && !start) {
      showError("Add a start time, or turn All day on.");
      els.start.focus();
      return;
    }
    if (!remote && start && end && end <= start) {
      showError("The end time has to be after the start time.");
      els.end.focus();
      return;
    }
    if (remote) {
      const endDate = els.endDate.value ? cleanDate(els.endDate.value) : date;
      if (!endDate) {
        showError("Choose a valid end date.");
        els.endDate.focus();
        return;
      }
      void submitRemote({ title, date, start, end, endDate });
      return;
    }
    if (googleAttempt?.body) {
      showError(`Retry with the original calendar. ${providerShortName(googleAttempt.provider || "google")} may already have saved the previous draft.`);
      return;
    }

    const list = loadLocal();
    if (!list) {
      showError("Saved events could not be read. Your draft is still open.");
      return;
    }
    const existing = editingId
      ? list.find((entry) => entry.id === editingId)
      : null;
    if (editingId && !existing) {
      showError("This local event was removed. Reopen the editor to add a new event.");
      return;
    }
    const record = cleanEvent({
      ...(existing || { id: newId() }),
      title,
      date,
      start,
      end,
      subject: els.subject ? cleanSubject(els.subject.value) : "",
      color: editorColor(),
      reminder,
      updatedAt: Date.now(),
    });
    if (!record) {
      showError("That event could not be saved.");
      return;
    }

    if (existing) {
      const index = list.findIndex((entry) => entry.id === existing.id);
      list[index] = record;
    } else {
      list.push(record);
    }
    if (!saveLocal(list)) {
      showError("That event could not be saved. Check that browser storage is available.");
      return;
    }
    planning?.eventsChanged();

    showSaved(record.id, record.date);
  }

  async function deleteRemote(event, fromEditor) {
    const ref = providerRefOf(event);
    const adapter = adapterFor(event);
    if (!ref || !adapter) return;
    const short = providerShortName(ref.provider);
    if (googleBusy || !confirmDialog) return;
    if (!adapter.canManage(adapterRefFor(event, ref))) {
      if (fromEditor) {
        showRemoteAccess(adapter, ref.provider);
        showError(els.googleAccess.hidden
          ? `This ${providerDisplayName(ref.provider, event.sourceLabel)} calendar is read-only. Refresh to check its permissions.`
          : `Reconnect ${short} editing to delete this event.`);
      }
      return;
    }
    setGoogleBusy(true, `Deleting from ${short}…`);
    try {
      if (!await confirmDialog(`Delete this ${short} event?`, "Delete", {
        detail: `“${event.title}” will be removed from ${ref.label} in ${providerDisplayName(ref.provider, event.sourceLabel)}.`,
      })) return;
      await adapter.remove(adapterRefFor(event, ref));
      if (fromEditor) closeEditor(true);
      await adapter.refresh(true);
      window.PomoraNotice.show({ message: `${short} event deleted.` });
    } catch (error) {
      if (fromEditor) {
        showError(error.message);
        showRemoteAccess(adapter, ref.provider);
      } else window.PomoraNotice.show({ message: error.message, type: "error" });
    } finally {
      setGoogleBusy(false);
    }
  }

  function requestDelete(event, after) {
    const run = () => {
      const list = loadLocal();
      if (!list || !saveLocal(list.filter((entry) => entry.id !== event.id))) {
        window.PomoraNotice.show({
          message: "The event could not be deleted. Check that browser storage is available.",
          type: "error",
        });
        return;
      }
      planning?.eventsChanged();
      render();
      if (els.addBtn) els.addBtn.focus();
      if (typeof after === "function") after();
    };
    const ask =
      typeof confirmDialog === "function"
        ? confirmDialog
        : typeof window.showConfirm === "function"
          ? window.showConfirm
          : null;
    if (ask) {
      const linked = event.id === planning?.examEventId();
      ask("Delete this event?", "Delete", {
          detail: linked
            ? "The linked countdown will need a new date. Copies in other calendars stay in place."
            : "It is removed from this browser. A copy you added to another calendar is not affected.",
        })
        .then((answer) => {
          if (answer) run();
        });
      return;
    }
    run();
  }

  function createExamEvent(exam, link) {
    const list = loadLocal();
    const record = cleanEvent({ title: exam.name, date: exam.date, updatedAt: Date.now() });
    if (!list || !record || !saveLocal([...list, record])) {
      return { error: "The calendar event could not be saved. Check that browser storage is available." };
    }
    if (link(record)) return { saved: true };

    const latest = loadLocal();
    if (latest && saveLocal(latest.filter((entry) => entry.id !== record.id))) {
      return { error: "The exam countdown could not be saved. Check that browser storage is available." };
    }
    return {
      event: record,
      error: "The event was created, but the countdown could not be linked. Save again to link it.",
    };
  }


  function downloadFile(text, name) {
    if (typeof download === "function") {
      download(text, name);
      return;
    }
    const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function exportEvent(event) {
    if (!event || typeof PomoraIcs === "undefined") return;
    downloadFile(
      PomoraIcs.buildEvents([event]),
      PomoraIcs.fileName("event"),
    );
  }


  let lastAutoRefresh = 0;

  /* Refreshing reads only when the user is looking at the calendar: switching
     to the Calendar tab, returning to the browser tab, or focusing the window.
     Changes made in Pomora remain immediate; provider changes appear as soon
     as the user returns. A true push channel needs a server, not a timer. */
  function refreshVisibleProviders() {
    if (!ready || !els || els.calendarPane.hidden || !els.card?.closest("#plannerModal.open") || isEditing()) return;
    const now = Date.now();
    if (now - lastAutoRefresh < 4_000) return;
    const readyAdapters = Object.values(providerAdapters).filter((adapter) =>
      adapter && typeof adapter.refresh === "function" && adapter.accountId?.());
    if (!readyAdapters.length) return;
    lastAutoRefresh = now;
    readyAdapters.forEach((adapter) => { void adapter.refresh(true); });
  }

  function setTab(name, focusTab = false) {
    if (!els) return;
    /* The tab strip is inert while the editor is open; this guard keeps a
       programmatic path from closing a draft without an explicit decision. */
    if (isEditing() && name !== "calendar") return;
    const isCalendar = name === "calendar";
    els.tabs.forEach((tab) => {
      const active = tab.dataset.plannerTab === name;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.tabIndex = active ? 0 : -1;
    });
    if (els.tasksPane) {
      els.tasksPane.hidden = isCalendar;
      els.tasksPane.classList.toggle("is-active", !isCalendar);
    }
    if (els.calendarPane) {
      els.calendarPane.hidden = !isCalendar;
      els.calendarPane.classList.toggle("is-active", isCalendar);
    }
    if (els.addTaskBtn) els.addTaskBtn.hidden = isCalendar;
    if (els.desktopActions) els.desktopActions.hidden = !isCalendar;
    if (els.plannerHeading) els.plannerHeading.textContent = isCalendar ? "Calendar" : "Task dashboard";
    if (els.card) els.card.dataset.plannerView = isCalendar ? "calendar" : "tasks";
    if (!isCalendar && els.calendars) els.calendars.open = false;
    if (!isCalendar && els.editor && !els.editor.hidden) closeEditor(false);
    if (isCalendar) {
      render();
      refreshVisibleProviders();
    }
    if (focusTab) {
      const tab = els.tabs.find((entry) => entry.dataset.plannerTab === name);
      if (tab) tab.focus();
    }
  }

  function onTabKeydown(event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") {
      return;
    }
    if (!els.tabs.length) return;
    event.preventDefault();
    const current = els.tabs.indexOf(event.currentTarget);
    let next = current;
    if (event.key === "ArrowLeft") next = (current - 1 + els.tabs.length) % els.tabs.length;
    if (event.key === "ArrowRight") next = (current + 1) % els.tabs.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = els.tabs.length - 1;
    const target = els.tabs[next];
    setTab(target.dataset.plannerTab, true);
  }


  function onGridClick(event) {
    const cell = event.target.closest("[data-day]");
    if (!cell) return;
    selectDay(cell.dataset.day);
  }

  function onGridKeydown(event) {
    const cell = event.target.closest("[data-day]");
    if (!cell) return;
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let step = steps[event.key];
    if (event.key === "Home" || event.key === "End") {
      const fromMonday = (parseDay(cell.dataset.day).getDay() + 6) % 7;
      step = event.key === "Home" ? -fromMonday : 6 - fromMonday;
    }
    if (step === undefined) return;
    event.preventDefault();
    const target = addDays(cell.dataset.day, step);
    let next = els.grid.querySelector(`[data-day="${target}"]`);
    if (!next) {
      cursor = monthStart(target);
      render();
      next = els.grid.querySelector(`[data-day="${target}"]`);
    }
    if (next) {
      els.grid.querySelectorAll("[data-day]").forEach((entry) => {
        entry.tabIndex = -1;
      });
      next.tabIndex = 0;
      next.focus({ preventScroll: true });
    }
  }

  function onAgendaClick(event) {
    const button = event.target.closest("[data-act]");
    if (!button) return;
    const id = button.dataset.id;
    if (!id) return;
    const kind = button.closest(".cal-event")?.dataset.kind;
    const record = allEvents().find((entry) => entry.id === id && entry.kind === kind);
    if (!record) return;
    if (record.kind === "task") {
      /* A provider response can repaint the agenda while the editor is open. */
      planning.openTask(record.taskId, () =>
        els.agendaList.querySelector(`[data-act="open-task"][data-id="${CSS.escape(id)}"]`) || els.addBtn,
      );
      return;
    }
    if (button.dataset.act === "toggle") {
      expandedId = expandedId === id ? "" : id;
      render();
      const row = els.agendaList.querySelector(
        `[data-act="toggle"][data-id="${CSS.escape(id)}"]`,
      );
      if (row) row.focus();
      return;
    }
    if (button.dataset.act === "edit" && canManageEvent(record)) {
      openEditor(record, button);
      return;
    }
    if (button.dataset.act === "delete" && canManageEvent(record)) {
      if (providerRefOf(record)) void deleteRemote(record, false);
      else requestDelete(record);
      return;
    }
    const move = button.dataset.act === "move-local";
    if ((move ? canMoveToLocal(record) : button.dataset.act === "copy" && canCopyToLocal(record)) &&
        confirmDialog && !googleBusy) {
      const ref = providerRefOf(record);
      const short = providerShortName(ref.provider);
      setGoogleBusy(true);
      const label = move ? "Move to Pomora" : "Copy to Pomora";
      void confirmDialog(move ? `Move this ${short} event to Pomora?` : "Copy this event to Pomora?", label, {
        detail: move
          ? `Pomora will save a local copy and then remove the event from ${ref.label} in ${providerDisplayName(ref.provider, record.sourceLabel)}.${ref.moveNote ? ` ${ref.moveNote}` : ""}`
          : `This copies the title and date or device-local times. Extra ${short} details stay in the original.`,
        danger: move,
      }).then((answer) => answer && transferToLocal(record, move)).catch((error) => {
        window.PomoraNotice.show({ message: error.message, type: "error" });
      }).finally(() => setGoogleBusy(false));
      return;
    }
    if (button.dataset.act === "ics") exportEvent(record);
  }

  function wireLayout() {
    const control = document.getElementById("plannerCalendarLayout");
    const choices = document.querySelectorAll("#plannerCalendarChoices [data-calendar-layout]");
    const wide = window.matchMedia("(min-width: 901px)");
    const side = els.monthwrap.parentElement.querySelector(".cal-side");
    const monthLine = els.todayBtn.parentElement;
    els.desktopActions.append(els.addBtn);
    const monthCard = els.monthFooter.parentElement;
    let layout = "month";
    try {
      if (localStorage.getItem(LAYOUT_KEY) === "agenda") layout = "agenda";
    } catch {}
    function apply() {
      els.calendar.dataset.layout = layout;
      choices.forEach((button) => {
        const active = button.dataset.calendarLayout === layout;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      const monthFirst = layout === "month" && wide.matches;
      const body = els.monthwrap.parentElement;
      const first = monthFirst ? els.monthwrap : side;
      if (body.firstElementChild !== first) body.prepend(first);

      const compact = wide.matches && layout === "agenda";
      const toolbarParent = compact ? monthCard : monthFirst ? els.monthwrap : els.calendar;
      if (els.toolbar.parentElement !== toolbarParent) toolbarParent.prepend(els.toolbar);
      const dateActions = compact ? els.monthFooter : monthLine;
      if (els.todayBtn.parentElement !== dateActions) {
        if (compact) dateActions.append(els.todayBtn, els.jumpWrap);
        else dateActions.append(els.jumpWrap, els.todayBtn);
      }
      const sourcesParent = compact ? els.monthwrap : monthFirst ? monthLine : els.toolbar;
      if (els.calendars.parentElement !== sourcesParent) {
        sourcesParent.insertBefore(els.calendars, monthFirst ? els.prevBtn : null);
      }
    }
    wide.addEventListener("change", apply);
    if (control) {
      control.value = layout;
      choices.forEach((button) => button.addEventListener("click", () => {
        control.value = button.dataset.calendarLayout;
        control.dispatchEvent(new Event("change"));
      }));
      control.addEventListener("change", () => {
        const next = control.value === "agenda" ? "agenda" : "month";
        if (PomoraStorage.writePreference(LAYOUT_KEY, next)) layout = next;
        control.value = layout;
        apply();
      });
    }
    apply();
  }

  function init(options) {
    if (ready) return true;
    const config = options && typeof options === "object" ? options : {};
    download = typeof config.download === "function" ? config.download : null;
    confirmDialog =
      typeof config.confirm === "function" ? config.confirm : null;
    subjectSource =
      typeof config.subjects === "function" ? config.subjects : null;
    if (typeof config.subjectColor === "function") {
      colorForSubject = config.subjectColor;
    }

    onRange = config.onRange;
    planning = config.planning;
    providerAdapters =
      config.providers && typeof config.providers === "object" ? { ...config.providers } : {};
    google = config.google || providerAdapters.google || null;
    if (google && !providerAdapters.google) providerAdapters.google = google;

    const calendar = document.getElementById("pomoraCalendar");
    if (!calendar) return false;

    els = {
      card: document.querySelector(".planner-card"),
      calendars: document.getElementById("calCalendars"),
      header: document.querySelector(".planner-header"),
      plannerHeading: document.getElementById("plannerHeading"),
      tabsWrap: document.querySelector(".planner-tabs"),
      tabs: [...document.querySelectorAll("[data-planner-tab]")],
      tasksPane: document.getElementById("plannerTasksPane"),
      calendarPane: document.getElementById("plannerCalendarPane"),
      addTaskBtn: document.getElementById("plannerAddBtn"),
      toolbar: document.querySelector(".cal-toolbar"),
      jumpWrap: document.getElementById("calJumpWrap"),
      monthwrap: document.querySelector(".cal-monthwrap"),
      monthFooter: document.getElementById("calMonthFooter"),
      desktopActions: document.getElementById("calDesktopActions"),
      agenda: document.querySelector(".cal-agenda"),
      grid: document.getElementById("calGrid"),
      monthLabel: document.getElementById("calMonthLabel"),
      agendaList: document.getElementById("calAgendaList"),
      agendaTitle: document.getElementById("calAgendaTitle"),
      agendaFrom: document.getElementById("calAgendaFrom"),
      backBtn: document.getElementById("calBackBtn"),
      addBtn: document.getElementById("calAddBtn"),
      calendar: document.getElementById("pomoraCalendar"),
      prevBtn: document.getElementById("calPrevBtn"),
      nextBtn: document.getElementById("calNextBtn"),
      todayBtn: document.getElementById("calTodayBtn"),
      jump: document.getElementById("calJumpDate"),
      editor: document.getElementById("calEventEditor"),
      form: document.getElementById("calEventForm"),
      heading: document.getElementById("calEventHeading"),
      title: document.getElementById("calEventTitle"),
      date: document.getElementById("calEventDate"),
      allDay: document.getElementById("calEventAllDay"),
      times: document.getElementById("calEventTimes"),
      start: document.getElementById("calEventStart"),
      end: document.getElementById("calEventEnd"),
      endDate: document.getElementById("calEventEndDate"),
      endDateWrap: document.getElementById("calEventEndDateWrap"),
      formGrid: calendar.querySelector(".cal-form-grid"),
      destination: document.getElementById("calEventCalendar"),
      destinationWrap: document.getElementById("calEventCalendarWrap"),
      googleHelp: document.getElementById("calEventGoogleHelp"),
      googleAccess: document.getElementById("calEventGoogleAccess"),
      progress: document.getElementById("calEventProgress"),
      subject: document.getElementById("calEventSubject"),
      colorInputs: [...document.querySelectorAll('input[name="calEventColor"]')],
      reminder: document.getElementById("calEventReminder"),
      error: document.getElementById("calEventError"),
      saveBtn: document.getElementById("calEventSaveBtn"),
      cancelBtn: document.getElementById("calEventCancelBtn"),
      deleteBtn: document.getElementById("calEventDeleteBtn"),
      importBtn: document.getElementById("calImportBtn"),
      importFile: document.getElementById("calImportFile"),
      importStatus: document.getElementById("calImportStatus"),
      importPanel: document.getElementById("calImportPanel"),
      importTitle: document.getElementById("calImportTitle"),
      importSummary: document.getElementById("calImportSummary"),
      importList: document.getElementById("calImportList"),
      importError: document.getElementById("calImportError"),
      importRun: document.getElementById("calImportRun"),
      importCancel: document.getElementById("calImportCancel"),
    };

    cursor = monthStart(todayISO());
    ready = true;
    wireLayout();

    /* The month's cell width changes at every layout breakpoint, so the dot
       count has to be measured again rather than trusted from the first paint. */
    if (typeof ResizeObserver === "function" && els.grid) {
      new ResizeObserver(() => fitDayDots()).observe(els.grid);
    }
    window.addEventListener("resize", fitDayDots);

    els.tabs.forEach((tab) => {
      tab.addEventListener("click", () => setTab(tab.dataset.plannerTab));
      tab.addEventListener("keydown", onTabKeydown);
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refreshVisibleProviders();
    });
    window.addEventListener("focus", refreshVisibleProviders);
    if (els.grid) {
      els.grid.addEventListener("click", onGridClick);
      els.grid.addEventListener("keydown", onGridKeydown);
    }
    if (els.agendaList) els.agendaList.addEventListener("click", onAgendaClick);
    if (els.importBtn && els.importFile) {
      els.importBtn.addEventListener("click", () => els.importFile.click());
    }
    if (els.importFile) {
      els.importFile.addEventListener("change", () => {
        const file = els.importFile.files?.[0];
        els.importFile.value = "";
        void handleImportFile(file);
      });
    }
    if (els.importRun) els.importRun.addEventListener("click", runImport);
    if (els.importCancel) els.importCancel.addEventListener("click", () => closeImportPreview(true));
    if (els.importList) {
      els.importList.addEventListener("change", () => {
        if (els.importRun) {
          els.importRun.disabled =
            !els.importList.querySelector('input[type="checkbox"]:checked:not(:disabled)');
        }
      });
    }
    if (els.importPanel) {
      els.importPanel.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeImportPreview(true);
          return;
        }
        if (event.key !== "Tab") return;
        const items = [
          ...els.importPanel.querySelectorAll("button:not(:disabled), input:not(:disabled)"),
        ].filter((node) => node.getClientRects().length);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      });
    }
    if (els.addBtn) els.addBtn.addEventListener("click", () => openEditor(null, els.addBtn));
    if (els.prevBtn) els.prevBtn.addEventListener("click", () => goMonth(-1));
    if (els.nextBtn) els.nextBtn.addEventListener("click", () => goMonth(1));
    if (els.todayBtn) els.todayBtn.addEventListener("click", goToday);
    if (els.backBtn) els.backBtn.addEventListener("click", showUpcoming);
    if (els.jump) {
      els.jump.addEventListener("change", () => {
        if (els.jump.value) selectDay(els.jump.value);
      });
    }
    if (els.form) els.form.addEventListener("submit", submitEditor);
    if (els.allDay) els.allDay.addEventListener("change", paintEditorTimes);
    els.destination.addEventListener("change", paintEditorDestination);
    els.googleAccess.addEventListener("click", () => {
      if (googleBusy) return;
      const source = editingEvent;
      const attempt = googleAttempt;
      const ref = providerRefOf(source);
      const provider = ref?.provider || attempt?.provider;
      const adapter = provider ? providerAdapters[provider] : null;
      if (!adapter?.authorize) return;
      void adapter.authorize(true, ref?.accountId || attempt?.accountId, (message, connected) => {
        if (!isEditing() || editingEvent !== source || googleAttempt !== attempt) return;
        els.progress.hidden = false;
        els.progress.textContent = connected
          ? `${providerShortName(provider)} editing enabled. Retry your change.`
          : message;
        if (connected) {
          if (document.activeElement === els.googleAccess) els.saveBtn.focus();
          els.googleAccess.hidden = true;
        }
      });
    });
    if (els.cancelBtn) els.cancelBtn.addEventListener("click", cancelEditor);
    if (els.deleteBtn) {
      els.deleteBtn.addEventListener("click", () => {
        if (googleBusy) return;
        if (providerRefOf(editingEvent)) {
          void deleteRemote(editingEvent, true);
          return;
        }
        const record = editingId
          ? loadLocal()?.find((entry) => entry.id === editingId)
          : null;
        if (record) requestDelete(record, () => closeEditor(false));
      });
    }
    if (els.editor) {
      els.editor.addEventListener("keydown", (event) => {
        if (event.key !== "Tab") return;
        const items = editorFocusables();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      });
    }

    /* Escape belongs to the topmost surface. A delete confirmation handles
       its own Escape in the shared overlay; otherwise the editor closes before
       the Planner, even if focus has been moved outside the form. */
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || !isEditing()) return;
        if (document.querySelector(".confirm-backdrop")) return;
        event.preventDefault();
        event.stopPropagation();
        void cancelEditor();
      },
      true,
    );

    setTab("tasks");
    render();
    return true;
  }

  function open() {
    if (!ready) return;
    if (els.editor && !els.editor.hidden) closeEditor(false);
    expandedId = "";
    setTab("tasks");
    render();
  }

  return {
    KEY,
    init,
    open,
    refresh: render,
    refreshPlanning,
    render,
    events: () => (loadLocal() || []).map(copy),
    createExamEvent,
    allEvents: () => allEvents().map(copy),
    setProviderEvents,
    clearProvider,
    isEditing,
    dayISO,
    todayISO,
  };
})();

if (typeof window !== "undefined") window.PlannerCalendar = PlannerCalendar;
