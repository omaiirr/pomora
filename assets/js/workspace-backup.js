// Workspace files preserve the original stored strings, including absent keys.
const WorkspaceBackup = (() => {
  const FORMAT = "pomora-workspace";
  const VERSION = 1;
  const MAX_BYTES = 256 * 1024 * 1024;
  const LEGACY = "timerStats_v1_bak";
  const PENDING = "pomoraWorkspaceRestorePending";
  const JOURNAL = ["pomora-workspace-restore", "journal"];
  const AUDIO = ["pomoraAudio", "files"];
  const THEMES = ["pomora-theme-media", "mediaFiles"];
  const bool = (value) => typeof value === "boolean";
  const text = (value) => typeof value === "string";
  const number = Number.isFinite;
  const numeric = (value) => number(value) || (text(value) && /^-?\d+(?:\.\d+)?$/.test(value) && number(Number(value)));
  const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const id = (value) => text(value) && value.trim().length > 0;
  const token = (value) => id(value) && /^[\w:-]+$/.test(value) && !["__proto__", "constructor", "prototype"].includes(value);
  const time = (value) => text(value) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  const instant = (value) => {
    if (!text(value)) return false;
    const year = new Date(value).getUTCFullYear();
    return year >= 1 && year <= 9999;
  };
  const day = (value) => text(value) && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(value + "T00:00:00Z").toJSON()?.slice(0, 10) === value;
  const optional = (test) => (value) => value == null || test(value);
  const blank = (test) => optional((value) => value === "" || test(value));
  const oneOf = (...choices) => (value) => choices.includes(value);
  const list = (test) => (value) => Array.isArray(value) && value.every(test);
  const fields = (value, tests) => object(value) &&
    Object.entries(tests).every(([key, test]) => test(value[key]));
  const dictionary = (value, test) => object(value) &&
    Object.entries(value).every(([key, entry]) => token(key) && test(entry));
  const records = (value, test) => list(test)(value) &&
    new Set(value.map((entry) => entry.id)).size === value.length;
  const color = (value) => text(value) && /^[\w#.,%()+ /-]{1,96}$/.test(value) &&
    CSS.supports("color", value);
  const mediaKey = (value) => text(value) && /^themeMedia:[\w:-]+:(?:image|video)$/.test(value);

  function mediaUrl(value, kind) {
    if (!text(value) || /["'<>\\\u0000-\u001f]/.test(value)) return false;
    if (value.startsWith("data:")) {
      return value.startsWith("data:" + kind + "/") &&
        /^data:(?:image\/(?:png|jpe?g|gif|webp|avif)|video\/(?:mp4|webm));base64,[\w+/]+={0,2}$/i.test(value);
    }
    try {
      const url = new URL(value, location.href);
      // Query strings and fragments can contain signed URLs or access tokens.
      return ["http:", "https:"].includes(url.protocol) &&
        !url.username && !url.password && !url.search && !url.hash;
    } catch {
      return false;
    }
  }

  function sceneOptions(value) {
    if (!object(value)) return false;
    function flat(options) {
      return object(options) && Object.entries(options).every(([key, entry]) => {
        if (!token(key)) return false;
        if (key === "colors" && Array.isArray(entry)) {
          return entry.length <= 8 && entry.every(color);
        }
        if (key === "type") return oneOf("maple", "oak", "birch", "blossom")(entry);
        if (key === "weather") return oneOf("clear", "hazy", "storm")(entry);
        return bool(entry) || (number(entry) && entry >= 0 && entry <= 1000) || color(entry);
      });
    }
    const scenes = Object.entries(value).filter(([, entry]) => object(entry));
    if (!scenes.length) return flat(value);
    const aliases = ["flourish", "constellation", "shootingstars", "rainwindow", "pine", "biolum"];
    return scenes.length === Object.keys(value).length && scenes.every(([key, entry]) =>
      (ThemeScenes.has(key) || aliases.includes(key)) && flat(entry));
  }

  function theme(value) {
    if (!fields(value, { id: token, name: text, createdAt: blank(instant), colors: optional((v) => dictionary(v, color)),
      overlay: optional((v) => fields(v, { color: blank(color) })) })) return false;
    return fields(value.bg, {
      type: oneOf("solid", "gradient", "image", "video", "scene"),
      color: blank(color), gradAngle: optional(numeric),
      gradStops: optional(list((v) => fields(v, { color, pos: numeric }))),
      imageSize: blank(oneOf("cover", "contain", "auto")), imagePos: blank(text),
      videoOpacity: optional(numeric),
      imageKey: blank((v) => mediaKey(v) && v.endsWith(":image")),
      videoKey: blank((v) => mediaKey(v) && v.endsWith(":video")),
      imageUrl: blank((v) => mediaUrl(v, "image")), imageDataUrl: blank((v) => mediaUrl(v, "image")),
      videoUrl: blank((v) => mediaUrl(v, "video")), videoDataUrl: blank((v) => mediaUrl(v, "video")),
      sceneId: blank(token), sceneBgColor: blank(color),
      sceneBgColors: optional((v) => dictionary(v, blank(color))),
      sceneOptions: optional(sceneOptions),
    });
  }

  function history(value) {
    if (!object(value) || ![undefined, 1, 2].includes(value.storeVersion)) return false;
    const legacy = value.storeVersion !== 2;
    const session = (v) => fields(v, {
      id: legacy ? optional(id) : id,
      type: id, date: instant, duration: (duration) => (legacy ? numeric(duration) : number(duration)) && Number(duration) >= 0,
      subject: optional(text), origin: optional(text), start: blank(instant), end: blank(instant),
      taskId: blank(id), taskTitle: optional(text),
    });
    if (!fields(value, {
      totalStudyTime: optional(numeric), totalBreakTime: optional(numeric),
      subjectTime: optional((totals) => object(totals) && Object.values(totals).every(numeric)),
    })) return false;
    if (legacy && value.sessions === undefined) return true;
    return legacy ? list(session)(value.sessions) : records(value.sessions, session);
  }

  const task = (v) => fields(v, {
    id: token, title: text, notes: optional(text), dueDate: blank(day), category: optional(text),
    priority: optional(text), subject: optional(text), estimate: optional((value) => text(value) || number(value)),
    status: optional(oneOf("active", "done")),
  });
  const event = (v) => fields(v, {
    id, title: id, date: day, start: blank(time), end: blank(time), subject: optional(text),
    color: optional(text), reminder: optional(oneOf("none", "day", "1day")), updatedAt: optional(number),
  }) && (!v.end || (v.start && v.end > v.start));
  const goals = (v) => fields(v, {
    exam: (e) => e === null || fields(e, { name: id, date: day, eventId: optional(id) }),
    targets: list((t) => fields(t, { subject: id, minutes: (n) => Number.isInteger(n) && n > 0 && n <= 3600 })),
  }) && new Set(v.targets.map((t) => t.subject.toLowerCase())).size === v.targets.length;

  const plain = {
    studyScratchpad: text, [LEGACY]: text, currentSubject: text,
    timerMode: oneOf("pomodoro", "stopwatch"),
    lastTimerMode: oneOf("focusMode", "shortBreakMode", "longBreakMode"),
    timerTheme: token, activeCustomThemeId: token, customThemeActiveId: token,
    quickStatsRange: oneOf("today", "week", "month", "all"),
    statsPatternView: oneOf("heat", "rhythm"),
    tlAutoDetectColors: oneOf("0", "1"), pomoraKeepSceneColors: oneOf("0", "1"),
    pomoraCalendarLayout: oneOf("month", "agenda"), koiCompanion: token,
  };
  for (const key of ["autoStartBreak", "timerSoundEnabled", "breakSoundEnabled",
    "pipAlwaysOnTop", "timerAnimationEnabled", "statisticsEnabled"]) plain[key] = oneOf("true", "false");

  const json = {
    timerStats: history, plannerTasks: (v) => records(v, task),
    [StudyNotes.KEY]: StudyNotes.valid,
    pomoraCalendarEvents: (v) => records(v, event), pomoraGoals: goals,
    customThemes: (v) => records(v, theme),
    themePresets: (v) => records(v, theme),
    sceneSavedPresets: (v) => dictionary(v, (bucket) => fields(bucket, {
      bgs: optional(list(color)), pairs: optional(list((pair) => dictionary(pair, color))),
    })),
    sceneLibraryState: (v) => fields(v, {
      sceneId: token, sceneOptions: optional(sceneOptions),
      sceneBgColor: blank(color),
    }),
    timerModes: (v) => fields(v, { focus: numeric, short: numeric, long: numeric }),
    pomoraDf: (v) => fields(v, { on: optional(bool), autoHide: optional(bool), autoHideSeconds: optional(numeric) }),
    pomoraShortcuts: (v) => fields(v, {
      space: optional(bool), reset: optional(bool), df: optional(bool),
      notes: optional(bool), tools: optional(bool), bindings: FocusMode.validBindings,
    }),
    pomoraTools: (v) => fields(v, { enabled: optional(bool), collapsed: optional(bool) }),
    pomoraPanel: object,
    pomoraSoundFavourites: list(token),
    pomoraWidgets: (v) => dictionary(v, (entry) => fields(entry, {
      x: number, y: number, w: number, h: number, open: bool,
    })),
    pomoraAudioPrefs: (v) => fields(v, {
      enabled: optional(bool), source: optional(oneOf("none", "noise", "ambience", "file")),
      noise: optional(oneOf("brown", "pink", "white")), ambience: blank(token),
      volume: optional(numeric), mute: optional(bool), fileName: optional(text),
      fileSize: optional(number), fileType: optional(text),
    }),
  };
  const advanced = /^advSettings_[\w-]+$/;
  const advancedPrefs = (v) => fields(v, {
    start: blank(color), end: blank(color), waveAccent: blank(color), anim: optional(bool),
    waveCustomEnabled: optional(bool), waveLowQuality: optional(bool),
    speed: optional(numeric), tsize: optional(numeric), jsize: optional(numeric),
  });
  const allowed = (key) => Object.hasOwn(plain, key) || Object.hasOwn(json, key) || advanced.test(key);

  function readLocal() {
    return Object.fromEntries(Object.keys(localStorage).filter(allowed)
      .sort().map((key) => [key, localStorage.getItem(key)]));
  }

  function mediaRefs(...lists) {
    const keys = new Set();
    for (const theme of lists.filter(Array.isArray).flat()) {
      for (const key of [theme?.bg?.imageKey, theme?.bg?.videoKey]) {
        if (mediaKey(key)) keys.add(key);
      }
    }
    return keys;
  }

  function excludeUnsafeThemeUrls(local, key) {
    if (!local[key]) return 0;
    let themes;
    try {
      themes = JSON.parse(local[key]);
    } catch {
      return 0; // inspectLocal reports unreadable records.
    }
    if (!Array.isArray(themes)) return 0;
    let excluded = 0;
    for (const theme of themes) {
      if (!object(theme?.bg)) continue;
      for (const kind of ["image", "video"]) {
        for (const suffix of ["Url", "DataUrl"]) {
          const field = kind + suffix;
          const value = theme.bg[field];
          if (text(value) && value && !mediaUrl(value, kind)) {
            delete theme.bg[field];
            excluded++;
          }
        }
      }
    }
    if (excluded) local[key] = JSON.stringify(themes);
    return excluded;
  }

  function inspectLocal(local) {
    if (!object(local)) throw new Error("The backup is missing its workspace data.");
    const parsed = Object.create(null);
    for (const [key, raw] of Object.entries(local)) {
      try {
        if (!allowed(key) || !text(raw)) throw new Error();
        if (Object.hasOwn(plain, key)) {
          if (!plain[key](raw)) throw new Error();
        } else {
          parsed[key] = JSON.parse(raw);
          const test = json[key] || advancedPrefs;
          if (!test(parsed[key])) throw new Error();
        }
      } catch {
        throw new Error(`Invalid or unsupported workspace data in ${allowed(key) ? key : "an unknown key"}.`);
      }
    }
    if (local.activeCustomThemeId && !parsed.customThemes?.some((theme) => theme.id === local.activeCustomThemeId)) {
      throw new Error("The active custom theme is missing from the backup.");
    }
    return parsed;
  }

  function transact([name, storeName], mode, operation) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      let blocked = false;
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onblocked = () => {
        blocked = true;
        reject(new Error("Browser file storage is blocked."));
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        try {
          if (blocked) return;
          const tx = db.transaction(storeName, mode);
          tx.onabort = () => reject(tx.error || new Error("Browser file storage write was interrupted."));
          const result = operation(tx.objectStore(storeName));
          tx.oncomplete = () => resolve(result);
        } catch (error) {
          reject(error);
        } finally {
          db.close();
        }
      };
    });
  }

  async function readFiles(database, keys) {
    if (!keys.length) return new Map();
    const requests = await transact(database, "readonly", (store) => keys.map((key) => store.get(key)));
    return new Map(keys.map((key, index) => [key, requests[index].result ?? null]));
  }

  async function writeFiles(database, files) {
    if (!files.size) return;
    await transact(database, "readwrite", (store) => {
      try {
        for (const [key, file] of files) {
          if (file === null) store.delete(key);
          else store.put(file, key);
        }
      } catch (error) {
        store.transaction.abort();
        throw error;
      }
    });
  }

  const locked = (run) => navigator.locks ? navigator.locks.request(FORMAT, run) : run();

  function writeLocal(local, keys, written = []) {
    const changes = [...keys].map((key) => ({
      key, previous: localStorage.getItem(key), next: local[key] ?? null,
    })).filter(({ previous, next }) => previous !== next);
    const delta = ({ key, previous, next }) => (next?.length ?? -key.length) - (previous?.length ?? -key.length);
    changes.sort((a, b) => delta(a) - delta(b));
    for (const { key, next } of changes) {
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, next);
      written.push(key);
    }
  }

  function encoded(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve({
        type: blob.type,
        data: reader.result.slice(reader.result.indexOf(",") + 1),
        ...(blob instanceof File ? { name: blob.name, lastModified: blob.lastModified } : {}),
      });
      reader.readAsDataURL(blob);
    });
  }

  function decoded(file, kind) {
    if (!fields(file, { type: text, data: text, name: optional(text), lastModified: optional(number) }) ||
        !/^[\x20-\x7e]*$/.test(file.type) ||
        (kind === "audio" && file.data.length > Math.ceil((20 * 1024 * 1024) / 3) * 4)) {
      throw new Error("Invalid uploaded media in the backup.");
    }
    let bytes;
    try {
      const binary = atob(file.data);
      bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    } catch {
      throw new Error("Invalid uploaded media in the backup.");
    }
    if (kind === "audio" && bytes.length > 20 * 1024 * 1024) {
      throw new Error("Invalid uploaded media size in the backup.");
    }
    return typeof file.name === "string"
      ? new File([bytes], file.name, { type: file.type, lastModified: file.lastModified })
      : new Blob([bytes], { type: file.type });
  }

  function checkAvailable() {
    if (localStorage.getItem(PENDING) !== null) throw new Error("Reload Pomora to recover the interrupted restore first.");
    if (localStorage.getItem("timerStats_demoActive") === "1") throw new Error("Close the demo history before using workspace backups.");
  }

  async function snapshot() {
    return locked(async () => {
      checkAvailable();
      const local = readLocal();
      const original = JSON.stringify(local);
      const excludedUrls = excludeUnsafeThemeUrls(local, "customThemes") + excludeUnsafeThemeUrls(local, "themePresets");
      const parsed = inspectLocal(local);
      const refs = mediaRefs(parsed.customThemes, parsed.themePresets);
      const [audio, themes] = await Promise.all([
        readFiles(AUDIO, ["current"]), readFiles(THEMES, [...refs]),
      ]);
      if (original !== JSON.stringify(readLocal())) {
        throw new Error("The workspace changed during export. Try again after saving your changes.");
      }
      if ([...themes.values()].some((blob) => !blob) ||
          (parsed.pomoraAudioPrefs?.source === "file" && !audio.get("current"))) {
        throw new Error("A saved upload is missing. Reattach or remove it before exporting.");
      }
      const audioBlob = audio.get("current");
      if ((audioBlob && (!(audioBlob instanceof Blob) || audioBlob.size > 20 * 1024 * 1024)) ||
          [...themes.values()].some((blob) => !(blob instanceof Blob))) {
        throw new Error("A saved upload is invalid or too large to back up.");
      }
      const total = (audioBlob?.size || 0) + [...themes.values()].reduce((sum, blob) => sum + blob.size, 0);
      if (total > MAX_BYTES * 0.75) throw new Error("Saved uploads exceed the 256 MB backup limit.");
      const themeFiles = [];
      for (const [key, blob] of themes) themeFiles.push([key, await encoded(blob)]);
      const media = { audio: audioBlob ? await encoded(audioBlob) : null, themes: Object.fromEntries(themeFiles) };
      return { backup: { format: FORMAT, version: VERSION, local, media }, excludedUrls };
    });
  }

  async function readBackup(file) {
    if (file.size > MAX_BYTES) throw new Error("The backup exceeds the 256 MB file limit.");
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error("Choose a valid Pomora workspace JSON file.");
    }
    if (data?.format !== FORMAT) throw new Error("This file is not a Pomora workspace backup.");
    if (data.version !== VERSION) throw new Error("This Pomora workspace backup version is unsupported.");
    const parsed = inspectLocal(data.local);
    const refs = mediaRefs(parsed.customThemes, parsed.themePresets);
    if (!object(data.media) || !Object.hasOwn(data.media, "audio") || !object(data.media.themes) ||
        Object.keys(data.media.themes).length !== refs.size ||
        [...refs].some((key) => !Object.hasOwn(data.media.themes, key)) ||
        (parsed.pomoraAudioPrefs?.source === "file" && data.media.audio === null)) {
      throw new Error("The uploaded files do not match the workspace records.");
    }
    const audio = data.media.audio === null ? null : decoded(data.media.audio, "audio");
    const themes = new Map(Object.entries(data.media.themes).map(([key, entry]) =>
      [key, decoded(entry, key.endsWith(":image") ? "image" : "video")]));
    const presetCount = Object.values(parsed.sceneSavedPresets || {}).reduce(
      (sum, bucket) => sum + (bucket.bgs?.length || 0) + (bucket.pairs?.length || 0), 0,
    );
    const summary = [
      `${parsed.plannerTasks?.length || 0} tasks`,
      `${parsed.timerStats?.sessions?.length || 0} sessions`,
      `${parsed.pomoraCalendarEvents?.length || 0} calendar events`,
      `${parsed.customThemes?.length || 0} custom themes`,
      `${presetCount + (parsed.themePresets?.length || 0)} saved presets`,
      `${parsed.pomoraGoals?.targets.length || 0} weekly targets`,
      `${themes.size + Number(Boolean(audio))} uploaded files`,
      parsed.pomoraGoals?.exam ? "exam countdown" : "no exam countdown",
      data.local.studyScratchpad ? "scratchpad notes" : "empty scratchpad",
      `${parsed[StudyNotes.KEY]?.length || 0} saved notes`,
      "saved preferences",
    ].join(" · ");
    const local = data.local;
    if (parsed.timerStats && parsed.timerStats.storeVersion !== 2) {
      local[LEGACY] ??= local.timerStats;
      local.timerStats = JSON.stringify(PomoraData.upgradeLegacy(parsed.timerStats));
    }
    return { local, audio, themes, summary };
  }

  function legacyHistory(raw) {
    try {
      return Number(JSON.parse(raw)?.storeVersion || 1) < 2;
    } catch {
      return false;
    }
  }

  function previousThemeKeys(raw) {
    try {
      return mediaRefs(JSON.parse(raw || "[]"));
    } catch {
      return new Set();
    }
  }

  async function clearJournal() {
    localStorage.removeItem(PENDING);
    // A leftover journal without a marker is ignored and replaced on the next restore.
    await writeFiles(JOURNAL, new Map([["previous", null]])).catch(() => {});
  }

  async function restore(backup) {
    return locked(async () => {
      checkAvailable();
      const local = readLocal();
      const next = { ...backup.local };
      if (Object.hasOwn(local, LEGACY)) next[LEGACY] = local[LEGACY];
      else if (local.timerStats && legacyHistory(local.timerStats)) next[LEGACY] = local.timerStats;
      const keys = [...new Set([...Object.keys(local), ...Object.keys(next)])];
      const themeKeys = [...new Set([
        ...previousThemeKeys(local.customThemes),
        ...previousThemeKeys(local.themePresets),
        ...backup.themes.keys(),
      ])];
      const [audio, themes] = await Promise.all([
        readFiles(AUDIO, ["current"]), readFiles(THEMES, themeKeys),
      ]);
      await writeFiles(JOURNAL, new Map([["previous", { local, keys, audio, themes }]]));
      if (JSON.stringify(local) !== JSON.stringify(readLocal())) {
        throw new Error("The workspace changed before restoration. Close other Pomora tabs and try again.");
      }
      localStorage.setItem(PENDING, "1");
      const written = [];
      let audioChanged = false;
      let themesChanged = false;
      try {
        writeLocal(next, keys, written);
        if (audio.get("current") || backup.audio) {
          await writeFiles(AUDIO, new Map([["current", backup.audio]]));
          audioChanged = true;
        }
        await writeFiles(THEMES, new Map(themeKeys.map((key) => [key, backup.themes.get(key) ?? null])));
        themesChanged = Boolean(themeKeys.length);
        await clearJournal();
      } catch {
        try {
          writeLocal(local, written);
          if (audioChanged) await writeFiles(AUDIO, audio);
          if (themesChanged) await writeFiles(THEMES, themes);
          await clearJournal();
        } catch {
          throw new Error("Restore paused during recovery. Reload Pomora to recover the previous workspace.", { cause: "recovery" });
        }
        throw new Error("Restore failed. Your previous workspace has been kept.");
      }
    });
  }

  const blockShortcuts = (event) => event.stopImmediatePropagation();

  function reportPendingRecovery(message) {
    window.PomoraNotice.show({ message, type: "error" });
    for (const element of document.body.children) {
      if (element.id !== "noticeStack") element.inert = true;
    }
    document.addEventListener("keydown", blockShortcuts, true);
  }

  // Start recovery before the application reads any workspace data.
  const startup = PomoraStorage.read(PENDING) === null ? null : locked(async () => {
    if (localStorage.getItem(PENDING) === null) return true;
    const previous = (await readFiles(JOURNAL, ["previous"])).get("previous");
    if (!previous) throw new Error("Recovery journal missing");
    writeLocal(previous.local, previous.keys);
    await writeFiles(AUDIO, previous.audio);
    await writeFiles(THEMES, previous.themes);
    await clearJournal();
    return true;
  }).catch(() => {
    const showError = () => reportPendingRecovery(
      "Workspace recovery is pending. Close other Pomora tabs and reload when browser storage is available.",
    );
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showError, { once: true });
    else showError();
    return false;
  });

  function init({ confirm, download, flush, canRestore }) {
    const exportButton = document.getElementById("workspaceBackupBtn");
    const restoreButton = document.getElementById("workspaceRestoreBtn");
    const input = document.getElementById("workspaceBackupFile");
    const status = document.getElementById("workspaceBackupStatus");
    let busy = false;

    async function operation(run) {
      if (busy) return;
      busy = true;
      status.textContent = "Working with browser storage…";
      try {
        await run();
      } catch (error) {
        status.textContent = error.message || "Browser storage is unavailable. Try again when storage is available.";
        if (error.cause === "recovery") reportPendingRecovery(status.textContent);
      } finally {
        busy = false;
      }
    }

    async function exportCurrent() {
      flush();
      const { backup, excludedUrls } = await snapshot();
      if (excludedUrls) {
        const approved = await confirm({
          message: "Some background URLs will be left out",
          variant: "workspace-backup-urls",
          detail: `${excludedUrls} theme background URLs contain credentials, queries, fragments or nonportable data. The backup keeps the themes and the rest of the workspace. You can replace those URLs with uploads to include their media.`,
          buttons: [
            { label: "Cancel", cls: "confirm-btn-cancel", value: false },
            { label: "Download backup", cls: "confirm-btn-primary", value: true },
          ],
        });
        if (!approved) {
          status.textContent = "Backup cancelled.";
          return false;
        }
      }
      const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
      if (blob.size > MAX_BYTES) throw new Error("The workspace exceeds the 256 MB backup limit.");
      download(blob, `pomora-workspace-${new Date().toISOString().slice(0, 10)}.json`);
      status.textContent = "Backup download requested. Check your downloads for the JSON file.";
      return true;
    }

    exportButton.addEventListener("click", () => operation(exportCurrent));
    restoreButton.addEventListener("click", () => { if (!busy) input.click(); });
    input.addEventListener("change", () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      operation(async () => {
        const backup = await readBackup(file);
        status.textContent = "";
        const choice = await confirm({
          message: "Restore workspace?",
          detailTitle: backup.summary,
          detail: "Restoring replaces the saved workspace on this browser, including uploads and settings. Close other Pomora tabs before continuing. Download a backup first to keep a copy of your current workspace.",
          variant: "workspace-restore",
          buttons: [
            { label: "Cancel", cls: "confirm-btn-cancel", value: "cancel" },
            { label: "Back up current workspace", cls: "confirm-btn-cancel", value: "backup" },
            { label: "Replace workspace", cls: "confirm-btn-danger", value: "restore" },
          ],
        });
        if (choice === "backup" && await exportCurrent()) {
          status.textContent += " Choose the restore file again when you’re ready.";
        }
        if (choice === "restore") {
          flush();
          canRestore();
          status.textContent = "Restoring your workspace…";
          document.body.inert = true;
          document.addEventListener("keydown", blockShortcuts, true);
          try {
            await restore(backup);
            location.reload();
          } catch (error) {
            document.body.inert = false;
            document.removeEventListener("keydown", blockShortcuts, true);
            throw error;
          }
        }
      });
    });
  }

  return { init, startup };
})();
