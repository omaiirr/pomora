const StudyToday = (() => {
  const LIMIT = 3;
  let pane;
  let content;
  let bridge;
  let signature;
  let midnightTimer;
  let lastDay;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function dateLabel(date) {
    return new Date(date + "T12:00:00").toLocaleDateString("en-GB", {
      day: "numeric", month: "short",
    });
  }

  function appendGroup(parent, title, rows, renderRow) {
    if (!rows.length) return;
    const heading = rows.length > LIMIT ? `${title} (${LIMIT} of ${rows.length})` : title;
    const list = element("ul", "", "tools-today-list");
    rows.slice(0, LIMIT).forEach((row) => list.append(renderRow(row)));
    parent.append(element("h3", heading, "tools-label"), list);
  }

  function taskAction(id, action) {
    return content.querySelector(`[data-today-task="${CSS.escape(id)}"] [data-today-action="${action}"]`) ||
      document.getElementById("studyTodayTab");
  }

  function taskRow(task) {
    const row = element("li", "", "tools-today-task");
    row.dataset.todayTask = task.taskId;
    const open = element("button", task.title, "tools-today-task-name");
    open.type = "button";
    open.dataset.todayAction = "open";
    const date = dateLabel(task.date);
    open.setAttribute("aria-label", `Open task: ${task.title}, due ${date}`);
    open.append(element("span", date, "tools-today-meta"));
    const start = element("button", "Start", "tools-goal-act");
    start.type = "button";
    start.dataset.todayAction = "start";
    start.setAttribute("aria-label", `Start studying: ${task.title}`);
    row.append(open, start);
    return row;
  }

  function detailRow(title, detail) {
    const row = element("li", title);
    row.append(element("span", detail, "tools-today-meta"));
    return row;
  }

  function eventTime(event) {
    if (!event.start) return "All day";
    return event.end ? `${event.start}–${event.end}` : event.start;
  }

  function refresh(snapshot) {
    if (!pane || pane.hidden || !snapshot) return;
    clearTimeout(midnightTimer);
    const tomorrow = new Date();
    tomorrow.setHours(24, 0, 0, 0);
    midnightTimer = setTimeout(() => refresh(bridge.snapshot()), tomorrow.getTime() - Date.now() + 100);

    const today = bridge.todayDate();
    if (today !== lastDay) {
      lastDay = today;
      bridge.syncCalendar?.();
    }
    const entries = bridge.calendarEntries();
    const deadlines = entries.filter((entry) => entry.kind === "task" && !entry.done)
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
    const events = entries.filter((entry) => entry.kind !== "task" && entry.date === today)
      .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
    const { exam, targets } = snapshot.goals;
    const upcomingExam = exam && !exam.missingEvent && exam.date >= today ? exam : null;
    const linkedExam = upcomingExam && events.find((event) => event.kind === "exam" && event.id === upcomingExam.eventId);
    const progress = snapshot.canRecord ? {
      minutes: snapshot.today?.minutes || 0,
      targets: targets.map(({ subject, minutes }) => ({
        subject,
        progress: `${bridge.formatMinutes(snapshot.week.bySubject[subject.trim().toLowerCase()] || 0)} of ${bridge.formatMinutes(minutes)}`,
      })),
    } : null;
    const nextSignature = JSON.stringify({ today, deadlines, events, upcomingExam, progress });
    if (nextSignature === signature) return;
    signature = nextSignature;

    const focused = document.activeElement;
    const task = focused?.closest("#studyTodayContent [data-today-task]");
    const fragment = document.createDocumentFragment();
    if (!deadlines.length && !events.length && !upcomingExam) {
      fragment.append(element("p", "No deadlines, events or upcoming exam.", "tools-empty"));
    }
    appendGroup(fragment, "Due today", deadlines.filter((row) => row.date === today), taskRow);
    appendGroup(fragment, "Overdue", deadlines.filter((row) => row.date < today), taskRow);
    appendGroup(fragment, "Upcoming deadlines", deadlines.filter((row) => row.date > today), taskRow);
    appendGroup(fragment, "Today's calendar", events.filter((event) => event !== linkedExam), (event) =>
      detailRow(event.title, [eventTime(event), event.sourceLabel].filter(Boolean).join(" · ")));
    appendGroup(fragment, "Exam", upcomingExam ? [upcomingExam] : [], (entry) => {
      const detail = linkedExam ? `Today · ${eventTime(linkedExam)}` : dateLabel(entry.date);
      return detailRow(entry.name, detail);
    });
    if (progress) {
      fragment.append(element("p", `Focus today · ${bridge.formatMinutes(progress.minutes)}`, "tools-today-focus"));
      appendGroup(fragment, "Weekly targets", progress.targets, (target) => detailRow(target.subject, target.progress));
    } else {
      fragment.append(element("p", "Statistics are off. Focus time and weekly progress are hidden.", "tools-empty"));
    }
    content.replaceChildren(fragment);
    if (task) {
      taskAction(task.dataset.todayTask, focused.dataset.todayAction).focus({ preventScroll: true });
    }
  }

  function init(options) {
    bridge = options;
    pane = document.getElementById("studyTodayPane");
    content = document.getElementById("studyTodayContent");
    document.getElementById("studyTodayPlanner").addEventListener("click", bridge.openPlanner);
    content.addEventListener("click", (event) => {
      const button = event.target.closest("[data-today-action]");
      if (!button) return;
      const id = button.closest("[data-today-task]").dataset.todayTask;
      if (button.dataset.todayAction === "start") bridge.start(id);
      else bridge.openTask(id, () => taskAction(id, "open"));
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !pane.hidden) refresh(bridge.snapshot());
    });
  }

  return { init, refresh };
})();
