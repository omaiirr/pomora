const PomoraIcs = (() => {
  const CRLF = "\r\n";
  const MAX_OCTETS = 75;
  const PRODID = "-//Pomora//Study Tools//EN";


  /** UTF-8 octets for one code point. `for...of` hands us whole code points,
   *  so a surrogate pair is never counted or split as two characters. */
  function octets(char) {
    const code = char.codePointAt(0);
    if (code <= 0x7f) return 1;
    if (code <= 0x7ff) return 2;
    if (code <= 0xffff) return 3;
    return 4;
  }

  function byteLength(text) {
    let total = 0;
    for (const char of text) total += octets(char);
    return total;
  }

  /** Folds one content line. Continuation lines start with one space, which is
   *  part of the 75-octet budget — the reason the limit is not 75 everywhere. */
  function fold(line) {
    if (byteLength(line) <= MAX_OCTETS) return line;

    const parts = [];
    let current = "";
    let bytes = 0;

    for (const char of line) {
      const size = octets(char);
      if (bytes + size > MAX_OCTETS) {
        parts.push(current);
        current = " ";
        bytes = 1;
      }
      current += char;
      bytes += size;
    }
    parts.push(current);

    return parts.join(CRLF);
  }


  /** Escaped exactly once, in one pass: order matters, because an escaped `\;`
   *  must not be re-escaped by the `;` rule. */
  function escapeText(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r\n|\r|\n/g, "\\n");
  }


  const pad = (value) => String(value).padStart(2, "0");

  function localStamp(date) {
    return (
      `${String(date.getFullYear()).padStart(4, "0")}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
      `T${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
    );
  }

  /** UTC `YYYYMMDDTHHMMSSZ`, for DTSTAMP only. */
  function utcStamp(date) {
    return (
      `${String(date.getUTCFullYear()).padStart(4, "0")}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
      `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
    );
  }

  /** A task's `dueDate` is `YYYY-MM-DD`; DUE;VALUE=DATE keeps it a date, so the
   *  task lands on that day in any timezone rather than drifting an hour. */
  function dateStamp(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
    return match ? `${match[1]}${match[2]}${match[3]}` : null;
  }


  /** `start` is on every v2 record; legacy shapes fall back to `date −
   *  duration`, the same rule the migration uses. */
  function sessionBounds(session) {
    const duration = Number(session.duration) || 0;
    const endFromDate = new Date(session.date);
    const start = session.start
      ? new Date(session.start)
      : new Date(endFromDate.getTime() - duration * 60_000);

    if (Number.isNaN(start.getTime())) return null;

    return { start, end: new Date(start.getTime() + duration * 60_000), duration };
  }

  function focusSessions(sessions) {
    return (Array.isArray(sessions) ? sessions : []).filter(
      (session) => session && session.type === "focus" && sessionBounds(session),
    );
  }

  function shipableTasks(tasks) {
    return (Array.isArray(tasks) ? tasks : []).filter(
      (task) => task && String(task.title || "").trim(),
    );
  }

  function uidFor(record, fallback) {
    const id = record && record.id ? String(record.id) : fallback;
    return escapeText(`${id}@pomora`);
  }


  function wrap(lines) {
    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      `PRODID:${PRODID}`,
      "CALSCALE:GREGORIAN",
      ...lines,
      "END:VCALENDAR",
      "",
    ]
      .map(fold)
      .join(CRLF);
  }

  /** Sessions → VEVENT. Stable UIDs (`${id}@pomora`) mean a re-import updates
   *  the same events instead of duplicating them. */
  function buildSessions(sessions, now = new Date()) {
    const stamp = utcStamp(now);
    const events = [];

    focusSessions(sessions).forEach((session) => {
      const bounds = sessionBounds(session);
      if (!bounds) return;

      const summary = session.subject || "Study session";
      const description = session.taskTitle
        ? `${bounds.duration} min · ${session.taskTitle}`
        : `${bounds.duration} min study block`;

      events.push(
        "BEGIN:VEVENT",
        `UID:${uidFor(session, `s_${session.date || "unknown"}`)}`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${localStamp(bounds.start)}`,
        `DTEND:${localStamp(bounds.end)}`,
        `SUMMARY:${escapeText(summary)}`,
        `DESCRIPTION:${escapeText(description)}`,
        "TRANSP:OPAQUE",
        "END:VEVENT",
      );
    });

    return wrap(events);
  }

  /** Tasks → VTODO. A done task is exported as completed rather than skipped,
   *  so the calendar mirrors the planner instead of quietly disagreeing. */
  function buildTasks(tasks, now = new Date()) {
    const stamp = utcStamp(now);
    const todos = [];

    shipableTasks(tasks).forEach((task) => {
      const due = dateStamp(task.dueDate);

      todos.push(
        "BEGIN:VTODO",
        `UID:${uidFor(task, `t_${String(task.title || "task")}`)}`,
        `DTSTAMP:${stamp}`,
        `SUMMARY:${escapeText(task.title)}`,
        ...(due ? [`DUE;VALUE=DATE:${due}`] : []),
        ...(task.status === "done" ? ["STATUS:COMPLETED"] : []),
        "END:VTODO",
      );
    });

    return wrap(todos);
  }


  const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
  /* A timed event with no end time is exported as this long, so the copy in a
     calendar app is a block rather than a zero-length point. Stated here and in
     the editor, never inferred by a calendar client. */
  const DEFAULT_MINUTES = 60;

  function shiftDay(stamp, days) {
    const match = /^(\d{4})(\d{2})(\d{2})$/.exec(String(stamp || ""));
    if (!match) return "";
    const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return `${String(date.getUTCFullYear()).padStart(4, "0")}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
  }

  const minutesOf = (time) => {
    const match = TIME.exec(String(time || ""));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  };

  const clockOf = (minutes) =>
    `${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}`;

  /** One alarm, only when the event asked for one. The trigger is relative to
   *  DTSTART, which is the rule every client implements; whether a client keeps
   *  it is a client question and is documented as such. */
  function alarmLines(event, title) {
    const trigger =
      event.reminder === "1day"
        ? "-P1D"
        : event.reminder === "day"
          ? "PT0S"
          : "";
    if (!trigger) return [];
    return [
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(title)}`,
      `TRIGGER:${trigger}`,
      "END:VALARM",
    ];
  }

  function buildEvents(events, now = new Date()) {
    const stamp = utcStamp(now);
    const blocks = [];

    (Array.isArray(events) ? events : []).forEach((event) => {
      if (!event || typeof event !== "object") return;
      const day = dateStamp(event.date);
      const title = String(event.title || "").trim();
      if (!day || !title) return;

      const start = TIME.test(String(event.start || "")) ? String(event.start) : "";
      let dtstart;
      let dtend;

      const google = event.google;
      if (google?.start?.date && dateStamp(google.end?.date)) {
        dtstart = `DTSTART;VALUE=DATE:${dateStamp(google.start.date)}`;
        dtend = `DTEND;VALUE=DATE:${dateStamp(google.end.date)}`;
      } else if (Number.isFinite(Date.parse(google?.start?.dateTime)) &&
          Number.isFinite(Date.parse(google?.end?.dateTime))) {
        dtstart = `DTSTART:${utcStamp(new Date(google.start.dateTime))}`;
        dtend = `DTEND:${utcStamp(new Date(google.end.dateTime))}`;
      } else if (!start) {
        dtstart = `DTSTART;VALUE=DATE:${day}`;
        dtend = `DTEND;VALUE=DATE:${shiftDay(day, 1)}`;
      } else {
        const startMinutes = minutesOf(start);
        const endMinutes = TIME.test(String(event.end || ""))
          ? minutesOf(event.end)
          : startMinutes + DEFAULT_MINUTES;
        /* An end at or before the start means the block crosses midnight; an
           end after 23:59 carries into the next day. */
        const carried =
          endMinutes <= startMinutes ? endMinutes + 24 * 60 : endMinutes;
        const days = Math.floor(carried / (24 * 60));
        const endClock = carried % (24 * 60);
        dtstart = `DTSTART:${day}T${clockOf(startMinutes)}00`;
        dtend = `DTEND:${shiftDay(day, days)}T${clockOf(endClock)}00`;
      }

      blocks.push(
        "BEGIN:VEVENT",
        `UID:event-${escapeText(String(event.id || `${day}-${title}`).replace(/\s+/g, "_"))}@pomora`,
        `DTSTAMP:${stamp}`,
        dtstart,
        dtend,
        `SUMMARY:${escapeText(title)}`,
        "TRANSP:OPAQUE",
        ...alarmLines(event, title),
        "END:VEVENT",
      );
    });

    return wrap(blocks);
  }

  function fileName(kind, now = new Date()) {
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    return `pomora-${kind}-${stamp}.ics`;
  }

  return {
    buildSessions,
    buildTasks,
    buildEvents,
    focusSessions,
    shipableTasks,
    escapeText,
    fold,
    byteLength,
    fileName,
    localStamp,
    utcStamp,
  };
})();

if (typeof window !== "undefined") window.PomoraIcs = PomoraIcs;
