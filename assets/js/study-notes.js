// The scratchpad and task descriptions keep their own storage and editors.
const StudyNotes = (() => {
  const KEY = "pomoraNotes";
  const matchSubject = (value) => String(value || "").trim().toLowerCase();
  let form;
  let related;
  let hooks;
  let fields;
  let draftBase;
  let loadedNote;
  let taskId;

  function valid(records) {
    return Array.isArray(records) && records.every((note) =>
      typeof note?.id === "string" && note.id.trim() &&
      typeof note.text === "string" && note.text.trim() && note.text.length <= 20_000 &&
      typeof note.subject === "string" && note.subject.length <= 60 &&
      typeof note.taskId === "string"
    ) && new Set(records.map((note) => note.id)).size === records.length;
  }

  function read() {
    try {
      const notes = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      return valid(notes) ? notes : null;
    } catch {
      return null;
    }
  }

  function status(message) {
    const notice = form.querySelector("[role=status]");
    notice.textContent = message;
  }

  function write(records) {
    try {
      localStorage.setItem(KEY, JSON.stringify(records));
      return true;
    } catch {
      status("Notes could not be saved. Check browser storage and try again.");
      return false;
    }
  }

  function noteLabel(note) {
    const line = note.text.trim().split(/\r?\n/, 1)[0];
    return line.length > 70 ? line.slice(0, 69) + "…" : line;
  }

  function setOptions(select, placeholder, entries, value = "") {
    select.replaceChildren(new Option(placeholder, ""), ...entries.map(([id, label]) => new Option(label, id)));
    select.value = value;
    if (select.selectedIndex < 0) select.selectedIndex = 0;
  }

  function readDraft() {
    return { text: fields.text.value, subject: fields.subject.value, taskId: fields.task.value };
  }

  function hasDraft() {
    if (!draftBase) return false;
    const draft = readDraft();
    return Object.keys(draftBase).some((key) => draftBase[key] !== draft[key]);
  }

  function paintDraft() {
    const dirty = hasDraft();
    fields.filter.disabled = fields.note.disabled = dirty;
    form.querySelector("[data-note-discard]").hidden = !dirty;
    form.querySelector("[data-note-delete]").hidden = dirty || !fields.note.value;
  }

  function paintTasks(selected) {
    const tasks = hooks.tasks().map((task) => [task.id, task.title || "Untitled task"]);
    if (selected && !tasks.some(([id]) => id === selected)) tasks.push([selected, "Deleted task"]);
    setOptions(fields.task, "No task", tasks, selected);
  }

  function sameNote(first, second) {
    return first && second && ["text", "subject", "taskId"].every((key) => first[key] === second[key]);
  }

  function pickNote(notes) {
    const note = notes.find(({ id }) => id === fields.note.value);
    loadedNote = note;
    fields.text.value = note?.text || "";
    fields.subject.value = note?.subject || "";
    paintTasks(note?.taskId);
    draftBase = readDraft();
    paintDraft();
  }

  function paint(notes, id = fields.note.value) {
    if (!notes) {
      status("Saved notes could not be loaded. Check browser storage.");
      return;
    }
    status("");
    const subjects = new Map();
    for (const name of [...hooks.subjects(), ...notes.map((note) => note.subject)]) {
      if (name && !subjects.has(matchSubject(name))) subjects.set(matchSubject(name), name);
    }
    const choices = [...subjects.values()].sort((a, b) => a.localeCompare(b));
    const filter = subjects.get(matchSubject(fields.filter.value));
    setOptions(fields.filter, "All subjects", choices.map((name) => [name, name]), filter);
    document.getElementById("savedNotesSubjects").replaceChildren(...choices.map((name) => new Option(name)));
    const matches = notes.filter((note) => !filter || matchSubject(note.subject) === matchSubject(filter));
    setOptions(fields.note, "New note", matches.map((note) => [note.id, noteLabel(note)]), id);
    pickNote(notes);
  }

  function showTask(id) {
    taskId = id;
    related.open = false;
    paintRelated();
  }

  function paintRelated() {
    const task = hooks.tasks().find((entry) => entry.id === taskId);
    related.hidden = !task;
    if (!task) return;
    const notes = read();
    const subject = matchSubject(task.subject);
    const matches = (notes || []).filter((note) =>
      note.taskId === task.id || (subject && matchSubject(note.subject) === subject));
    related.hidden = notes !== null && matches.length === 0;
    const select = related.querySelector("select");
    const preview = related.querySelector("p");
    select.parentElement.hidden = !matches.length;
    const selected = matches.find((note) => note.id === select.value) || matches[0];
    select.replaceChildren(...matches.map((note) => new Option(noteLabel(note), note.id)));
    if (selected) select.value = selected.id;
    preview.textContent = selected?.text || (notes ? "No saved notes for this task or subject." : "Saved notes could not be loaded.");
  }

  function init(options) {
    hooks = options;
    form = document.getElementById("savedNotesView");
    related = document.getElementById("taskRelatedNotes");
    const toggle = document.getElementById("savedNotesToggle");
    const scratchpad = document.getElementById("notesScratchpadView");
    fields = Object.fromEntries(["filter", "note", "text", "subject", "task"].map((name) => [name, form.elements.namedItem(name)]));
    draftBase = readDraft();
    toggle.addEventListener("click", () => {
      const open = form.hidden;
      form.hidden = !open;
      scratchpad.hidden = open;
      toggle.setAttribute("aria-expanded", String(open));
      toggle.textContent = open ? "Back to scratchpad" : "Saved notes";
      if (open && !hasDraft()) paint(read());
      if (!open) document.getElementById("scratchpadText").focus();
    });
    fields.task.addEventListener("focus", () => paintTasks(fields.task.value));
    fields.filter.addEventListener("change", () => {
      status("");
      paint(read(), "");
    });
    fields.note.addEventListener("change", () => {
      status("");
      const notes = read();
      if (notes) pickNote(notes);
      else status("Saved notes could not be loaded. Check browser storage.");
    });
    form.addEventListener("input", () => {
      status("");
      paintDraft();
    });
    form.querySelector("[data-note-discard]").addEventListener("click", () => {
      const notes = read();
      if (notes) paint(notes);
      else {
        fields.text.value = draftBase.text;
        fields.subject.value = draftBase.subject;
        fields.task.value = draftBase.taskId;
        paintDraft();
      }
      status("");
      fields.note.focus();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const draft = readDraft();
      if (!draft.text.trim()) {
        status("Enter some text for the note.");
        fields.text.focus();
        return;
      }
      const notes = read();
      const selected = fields.note.value;
      const current = notes?.find((entry) => entry.id === selected);
      if (notes && selected && !sameNote(loadedNote, current)) {
        status("This note changed in another tab. Copy your draft before discarding it and reopening the note.");
        return;
      }
      const id = selected || (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
      const note = { ...draft, id, subject: draft.subject.trim() };
      const next = notes && [note, ...notes.filter((entry) => entry.id !== id)];
      if (!next || !valid(next)) {
        status("This note could not be saved. Check browser storage and the note fields.");
        return;
      }
      if (!write(next)) return;
      if (matchSubject(fields.filter.value) !== matchSubject(note.subject)) fields.filter.value = "";
      paint(next, id);
      paintRelated();
      status("Note saved.");
    });
    form.querySelector("[data-note-delete]").addEventListener("click", async () => {
      const id = fields.note.value;
      if (!id || !await hooks.confirm("Delete this saved note?", "Delete note")) return;
      const notes = read();
      if (!notes) {
        status("Saved notes could not be loaded. Check browser storage.");
        return;
      }
      if (!sameNote(loadedNote, notes.find((note) => note.id === id))) {
        status("This note changed in another tab. Reopen it before deleting.");
        return;
      }
      const next = notes.filter((note) => note.id !== id);
      if (!write(next)) return;
      paint(next, "");
      paintRelated();
      fields.note.focus();
      status("Note deleted.");
    });
    related.querySelector("select").addEventListener("change", paintRelated);
  }

  return { KEY, valid, init, showTask, hasDraft };
})();
