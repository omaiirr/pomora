/**
 * Exam countdown and per-subject weekly targets (4.1).
 *
 * Two plans a student makes before the week starts: the date the course is
 * heading for, and how many hours each subject should get by Sunday. Both are
 * content, not preferences — `Reset all settings` leaves them alone, and they
 * outlive a cleared task list because a target names a subject, never a task.
 *
 * The store is the whole of this module's job: it validates what it is given,
 * writes one key and hands back a copy. The week's *logged* minutes are not
 * here. They are the session store's answer and `timer.js` is its reader; the
 * panel must never open `timerStats` itself, which is why the numbers arrive
 * through the bridge beside the tasks. The planner stays in sync the same way:
 * a target's subject is matched case-insensitively against the sessions' own
 * `subject`, and the subjects offered come from the page's list, which already
 * unions the clock's select with every task the planner holds.
 */
const StudyGoals = (() => {
  "use strict";

  const KEY = "pomoraGoals";
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const NAME_MAX = 80;
  /* 60 hours a week is already more than a full-time course; a target above it
     is a typo rather than an ambition, so the store clamps instead of keeping
     900h and showing a bar that can never fill. */
  const MINUTES_MAX = 60 * 60;

  let state = { exam: null, targets: [] };
  let readable = true;

  function cleanName(value) {
    return String(value == null ? "" : value)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, NAME_MAX);
  }

  /** `YYYY-MM-DD` if it is a real calendar day, `""` otherwise. Parsed at noon
   *  local so a date never slips a day through a timezone. */
  function cleanDate(value) {
    const text = String(value == null ? "" : value).trim();
    if (!ISO.test(text)) return "";
    const date = new Date(`${text}T12:00:00`);
    if (Number.isNaN(date.getTime())) return "";
    return dayISO(date) === text ? text : "";
  }

  function cleanMinutes(value) {
    const minutes = Math.round(Number(value));
    if (!Number.isFinite(minutes) || minutes <= 0) return 0;
    return Math.min(minutes, MINUTES_MAX);
  }

  function dayISO(date) {
    const d = new Date(date);
    return `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function normalise(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const examDate = cleanDate(source.exam && source.exam.date);
    const exam = examDate
      ? { name: cleanName(source.exam.name) || "Exam", date: examDate }
      : null;
    if (exam && typeof source.exam.eventId === "string" && source.exam.eventId.trim()) {
      exam.eventId = source.exam.eventId;
    }
    const seen = new Set();
    const targets = [];
    (Array.isArray(source.targets) ? source.targets : []).forEach((entry) => {
      if (!entry || typeof entry !== "object") return;
      const subject = cleanName(entry.subject);
      const minutes = cleanMinutes(entry.minutes);
      if (!subject || !minutes) return;
      const key = subject.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      targets.push({ subject, minutes });
    });
    return { exam, targets };
  }

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "null");
      readable = raw === null || (typeof raw === "object" && !Array.isArray(raw));
      state = normalise(raw);
    } catch {
      readable = false;
    }
    return all();
  }

  function save(next) {
    if (!readable) return false;
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
      state = next;
      return true;
    } catch {
      return false;
    }
  }

  function all() {
    return {
      exam: state.exam ? { ...state.exam } : null,
      targets: state.targets.map((target) => ({ ...target })),
    };
  }

  function examEventId() {
    return state.exam?.eventId;
  }

  function setExam(exam) {
    const next = normalise({ exam, targets: state.targets });
    return (!exam || Boolean(next.exam)) && save(next);
  }

  /** Upserts one subject's weekly target; zero minutes removes it, because
   *  "no target" and "a target of nothing" are the same plan. */
  function setTarget(subject, minutes) {
    const name = cleanName(subject);
    const wanted = cleanMinutes(minutes);
    const key = name.toLowerCase();
    if (!key) return false;
    const targets = state.targets.filter(
      (target) => target.subject.toLowerCase() !== key,
    );
    if (wanted) targets.push({ subject: name, minutes: wanted });
    targets.sort((a, b) => a.subject.localeCompare(b.subject));
    return save({ exam: state.exam, targets });
  }

  function targetFor(subject) {
    const key = cleanName(subject).toLowerCase();
    const found = state.targets.find(
      (target) => target.subject.toLowerCase() === key,
    );
    return found ? found.minutes : 0;
  }

  /** Whole days from today to the exam. A date is a day, not an instant, so
   *  both ends are taken at local midnight and the answer cannot depend on the
   *  time of day it is asked: 0 is today, 1 tomorrow, negative is past. */
  function daysUntil(dateValue) {
    const text = cleanDate(dateValue);
    if (!text) return null;
    const target = new Date(`${text}T12:00:00`);
    const now = new Date();
    const today = now.setHours(0, 0, 0, 0);
    const examDay = target.setHours(0, 0, 0, 0);
    return Math.round((examDay - today) / 86400000);
  }

  return {
    KEY,
    init: load,
    load,
    all,
    examEventId,
    setExam,
    setTarget,
    targetFor,
    daysUntil,
    dayISO,
  };
})();
