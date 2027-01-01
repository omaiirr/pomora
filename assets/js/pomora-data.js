// Session store for Pomora: v2 records with a one-shot v1 migration.
//
// Loaded before timer.js (see _layouts/default.html). Every session write in the
// app goes through this module so the record shape cannot drift between the
// timer, manual entry, CSV import and the demo seeder.
//
// Date rule (study-tools plan §5.2): `date` is the instant the session ENDED,
// which is what the legacy writer produced (`logSession` runs on completion).
// `end` duplicates it, and `start` is new: the end instant minus the duration.
// Readers keep using `date`, so migration changes nothing they display.
const PomoraData = (() => {
  const STORE_KEY = "timerStats";
  const BACKUP_KEY = "timerStats_v1_bak";
  const VERSION = 2;
  const UNSPECIFIED_LABEL = "Unspecified";
  const MINUTE_MS = 60000;

  const isObject = (value) =>
    value !== null && typeof value === "object" && !Array.isArray(value);

  function safeParse(raw, fallback) {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch (error) {
      console.warn("PomoraData: existing data is not valid JSON", error);
      return fallback;
    }
  }

  function fnv1a(value) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index++) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }

  function newId() {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
    ) {
      return "s_" + crypto.randomUUID();
    }
    return "s_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function deriveId({ type, date, duration, subject }) {
    return (
      "s_" +
      fnv1a([type, date, String(duration), subject || ""].join("|"))
    );
  }

  function toIso(value) {
    if (value === null || value === undefined || value === "") return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  /**
   * Fills in the v2 fields without discarding anything already stored.
   * `type` is preserved verbatim: live records use "focus" | "short" | "long",
   * older demo rows use "break". Every reader only compares against "focus".
   */
  function normaliseSession(raw, fallbackOrigin, usedIds) {
    const source = isObject(raw) ? raw : {};
    const durationValue = Number(source.duration);
    const duration =
      Number.isFinite(durationValue) && durationValue > 0 ? durationValue : 0;
    const endIso = toIso(source.end) || toIso(source.date);
    const type =
      typeof source.type === "string" && source.type ? source.type : "focus";
    const subject = source.subject === undefined ? null : source.subject;

    let startIso = toIso(source.start);
    if (!startIso && endIso) {
      const start = new Date(Date.parse(endIso) - duration * MINUTE_MS);
      if (!Number.isNaN(start.getTime())) startIso = start.toISOString();
    }

    let id = typeof source.id === "string" && source.id ? source.id : "";
    if (!id) {
      const base = deriveId({
        type,
        date: endIso || String(source.date || ""),
        duration,
        subject,
      });
      id = base;
      let suffix = 2;
      while (usedIds.has(id)) id = `${base}-${suffix++}`;
    }
    usedIds.add(id);

    return {
      ...source,
      id,
      type,
      duration,
      subject,
      date: endIso || source.date || null,
      start: startIso,
      end: endIso,
      origin: source.origin || fallbackOrigin,
      taskId: source.taskId === undefined ? null : source.taskId,
      taskTitle: source.taskTitle === undefined ? null : source.taskTitle,
    };
  }

  function totalsOf(sessions) {
    let totalStudyTime = 0;
    let totalBreakTime = 0;
    const subjectTime = Object.create(null);

    sessions.forEach((session) => {
      const minutes = Number(session.duration) || 0;
      if (session.type === "focus") {
        totalStudyTime += minutes;
        const key =
          String(session.subject || "").trim() || UNSPECIFIED_LABEL;
        subjectTime[key] = (subjectTime[key] || 0) + minutes;
      } else {
        totalBreakTime += minutes;
      }
    });

    return { totalStudyTime, totalBreakTime, subjectTime };
  }

  function getStats(forWrite = false) {
    let base = {};
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (!isObject(parsed) || ("sessions" in parsed && !Array.isArray(parsed.sessions))) {
          throw new Error("Invalid session store");
        }
        base = parsed;
      }
    } catch (error) {
      if (forWrite) throw error;
    }
    const sessions = Array.isArray(base.sessions) ? base.sessions.filter(isObject) : [];

    return {
      storeVersion: VERSION,
      sessions,
      totalStudyTime: Number(base.totalStudyTime) || 0,
      totalBreakTime: Number(base.totalBreakTime) || 0,
      subjectTime: isObject(base.subjectTime) ? base.subjectTime : {},
    };
  }

  function getSessions() {
    return getStats().sessions;
  }

  function saveStats(stats) {
    const source = isObject(stats) ? stats : {};
    const usedIds = new Set();
    const sessions = (Array.isArray(source.sessions) ? source.sessions : []).map(
      (session) => normaliseSession(session, "timer", usedIds),
    );

    const next = { storeVersion: VERSION, sessions, ...totalsOf(sessions) };
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
    return next;
  }

  function logSession(type, duration, options) {
    const opts = options || {};
    const end = toIso(opts.end) || new Date().toISOString();
    const origin = opts.origin || "timer";
    const stats = getStats(true);
    const usedIds = new Set(
      stats.sessions.map((session) => session && session.id).filter(Boolean),
    );

    const session = normaliseSession(
      {
        id: newId(),
        type,
        duration,
        subject: opts.subject === undefined ? null : opts.subject,
        date: end,
        origin,
        taskId: opts.taskId || null,
        taskTitle: opts.taskTitle || null,
      },
      origin,
      usedIds,
    );

    stats.sessions.push(session);
    saveStats(stats);
    return session;
  }

  /**
   * Edits one record in place. Keeps `id` and `origin`, and re-derives
   * `date`/`end` from `start + duration` so the single date rule (§5.2) is
   * enforced by the store rather than by each caller.
   */
  function updateSession(id, patch) {
    const stats = getStats(true);
    const at = stats.sessions.findIndex(
      (session) => session && session.id === id,
    );
    if (at === -1) return null;

    const merged = { ...stats.sessions[at], ...(isObject(patch) ? patch : {}) };
    const startMs = Date.parse(merged.start);
    if (!Number.isNaN(startMs)) {
      const end = new Date(
        startMs + (Number(merged.duration) || 0) * MINUTE_MS,
      ).toISOString();
      merged.date = end;
      merged.end = end;
    }

    stats.sessions[at] = merged;
    const saved = saveStats(stats);
    return saved.sessions.find((session) => session.id === id) || null;
  }

  function deleteSession(id) {
    const stats = getStats(true);
    const kept = stats.sessions.filter((session) => !session || session.id !== id);
    if (kept.length === stats.sessions.length) return false;
    stats.sessions = kept;
    saveStats(stats);
    return true;
  }

  function taskMinutes(sessions = getSessions()) {
    const totals = Object.create(null);
    sessions.forEach((session) => {
      if (!session || session.type !== "focus" || !session.taskId) return;
      const minutes = Number(session.duration) || 0;
      totals[session.taskId] = (totals[session.taskId] || 0) + minutes;
    });
    return totals;
  }

  /**
   * Detaches every session from a task that is being deleted, keeping the title
   * as a snapshot so history stays readable (D10). One pass, one write.
   */
  function unlinkTask(taskId, title) {
    if (!taskId) return 0;
    const stats = getStats(true);
    let changed = 0;

    stats.sessions.forEach((session) => {
      if (!session || session.taskId !== taskId) return;
      session.taskId = null;
      if (typeof title === "string" && title) session.taskTitle = title;
      changed++;
    });

    if (changed) saveStats(stats);
    return changed;
  }

  function resetStats() {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({
        storeVersion: VERSION,
        sessions: [],
        totalStudyTime: 0,
        totalBreakTime: 0,
        subjectTime: {},
      }),
    );
  }

  /**
   * One-shot migration. Returns a status object instead of throwing, so a
   * blocked or full localStorage can never take the page down.
   */
  function migrate() {
    let raw;
    try {
      raw = localStorage.getItem(STORE_KEY);
    } catch (error) {
      return { status: "unavailable" };
    }

    if (raw === null) return { status: "empty" };

    const parsed = safeParse(raw, null);
    if (!isObject(parsed)) {
      /* Unreadable data: keep a copy before anything can overwrite it, and do
         not touch the live key. */
      try {
        if (localStorage.getItem(BACKUP_KEY) === null) {
          localStorage.setItem(BACKUP_KEY, raw);
        }
      } catch (error) {
      }
      return { status: "unreadable" };
    }

    if (Number(parsed.storeVersion) >= VERSION) return { status: "current" };

    try {
      if (localStorage.getItem(BACKUP_KEY) === null) {
        localStorage.setItem(BACKUP_KEY, raw);
      }
    } catch (error) {
      return { status: "quota", error: String(error && error.message) };
    }

    const next = upgradeLegacy(parsed);

    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(next));
    } catch (error) {
      /* Leave v1 untouched; the next load retries. */
      return { status: "quota", error: String(error && error.message) };
    }

    return { status: "migrated", count: next.sessions.length };
  }

  function upgradeLegacy(parsed) {
    const usedIds = new Set();
    const sessions = (Array.isArray(parsed.sessions) ? parsed.sessions : []).map(
      (session) => normaliseSession(session, "timer", usedIds),
    );
    return { storeVersion: VERSION, sessions, ...totalsOf(sessions) };
  }

  function restore(raw) {
    if (!raw) {
      localStorage.removeItem(STORE_KEY);
      return false;
    }
    const parsed = safeParse(raw, null);
    if (!isObject(parsed)) return false;
    const usedIds = new Set();
    const sessions = (Array.isArray(parsed.sessions) ? parsed.sessions : []).map(
      (session) => normaliseSession(session, "timer", usedIds),
    );
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({ storeVersion: VERSION, sessions, ...totalsOf(sessions) }),
    );
    return true;
  }

  let lastMigration;
  if (WorkspaceBackup.startup) {
    WorkspaceBackup.startup.then((recovered) => {
      if (recovered) lastMigration = migrate();
    });
  } else {
    lastMigration = migrate();
  }

  return {
    VERSION,
    STORE_KEY,
    BACKUP_KEY,
    upgradeLegacy,
    get lastMigration() { return lastMigration; },
    getStats,
    getSessions,
    saveStats,
    logSession,
    updateSession,
    deleteSession,
    taskMinutes,
    unlinkTask,
    resetStats,
    restore,
  };
})();
