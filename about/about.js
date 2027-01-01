(() => {
  document.documentElement.classList.add("js");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const motion = reduced ? "auto" : "smooth";

  const head = document.querySelector("[data-head]");
  const onScroll = () => {
    if (head) head.classList.toggle("is-stuck", window.scrollY > 18);
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  /* Live scene. core.js declares ThemeScenes with const, so it is a global
     lexical binding rather than window.ThemeScenes — test it directly.
     Switching crossfades through a snapshot canvas: the core only runs one
     canvas at a time, so the outgoing frame is drawn (drawImage — no PNG
     encode) onto .scene-snap, the incoming scene is prewarmed and started
     underneath, and the snapshot fades out with WAAPI so rapid clicks
     retarget instead of desyncing. The poster behind the canvas matches the
     selected scene, so scroll-away/return restarts never flash Ocean. The
     selected scene also retints the page palette (html[data-scene] in
     styles.css) and is handed to the app on Open Pomora via its own
     sceneLibraryState preference key. */
  const canvas = document.getElementById("heroScene");
  const snap = document.querySelector(".scene-snap");
  const sceneButtons = [...document.querySelectorAll(".scene-option")];
  const sceneNames = [...document.querySelectorAll("[data-scene-name]")];
  const scenes = typeof ThemeScenes !== "undefined" ? ThemeScenes : null;
  let sceneSeq = 0;
  let currentScene = "ocean";
  let pickedScene = null;
  let sceneRunning = false;
  let heroVisible = true;
  let previewVisible = false;
  let previewRunning = false;
  let previewScene = null;
  const liveCanvas = document.querySelector("[data-live-scene-canvas]");
  function startPreviewScene(id) {
    if (!liveCanvas || !scenes) return;
    if (previewRunning && previewScene === id) return;
    try {
      scenes.start(id, {}, liveCanvas);
    } catch (error) {}
    previewRunning = true;
    previewScene = id;
    sceneRunning = false;
    liveCanvas.classList.add("live-scene-live");
  }
  function syncSceneCanvas() {
    if (heroVisible) {
      if (previewRunning) {
        previewRunning = false;
        previewScene = null;
        if (liveCanvas) liveCanvas.classList.remove("live-scene-live");
        startScene(currentScene, true);
      } else if (!sceneRunning) {
        startScene(currentScene, true);
      }
    } else if (previewVisible) {
      startPreviewScene(currentScene);
    } else {
      if (sceneRunning || previewRunning) {
        try {
          scenes.stop();
        } catch (error) {}
      }
      sceneRunning = false;
      previewRunning = false;
      canvas.classList.remove("is-live");
      if (liveCanvas) liveCanvas.classList.remove("live-scene-live");
    }
  }

  function startScene(id, instant) {
    if (!canvas || !scenes) return;
    const token = ++sceneSeq;
    if (instant || reduced) {
      try {
        scenes.start(id, {}, canvas);
      } catch (error) {
        /* The poster stays behind the canvas. */
      }
      canvas.style.transition = "none";
      canvas.classList.add("is-live");
      void canvas.offsetWidth;
      canvas.style.transition = "";
      if (snap) {
        snap.getAnimations().forEach((a) => a.cancel());
        snap.style.opacity = "0";
      }
      sceneRunning = true;
      return;
    }
    let hasSnap = false;
    if (snap && canvas.width > 0 && sceneRunning) {
      try {
        snap.width = canvas.width;
        snap.height = canvas.height;
        const ctx = snap.getContext("2d");
        ctx.drawImage(canvas, 0, 0);
        snap.getAnimations().forEach((a) => a.cancel());
        snap.style.opacity = "1";
        hasSnap = true;
      } catch (error) {
        hasSnap = false;
      }
    }
    const begin = () => {
      if (token !== sceneSeq) return;
      try {
        scenes.start(id, {}, canvas);
      } catch (error) {
        /* The poster stays behind the canvas. */
      }
      canvas.classList.add("is-live");
      sceneRunning = true;
      if (snap && hasSnap) {
        const anim = snap.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 550,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "forwards",
        });
        anim.finished
          .then(() => {
            if (token === sceneSeq) snap.style.opacity = "0";
          })
          .catch(() => {});
      }
    };
    if (typeof scenes.ensure === "function") {
      scenes.ensure(id).then(begin, begin);
    } else {
      begin();
    }
  }

  function selectScene(id, name, userPicked) {
    if (!id || (id === currentScene && userPicked === undefined)) return;
    currentScene = id;
    if (userPicked) {
      pickedScene = id;
      try {
        localStorage.setItem("pomoraLandingScene", id);
      } catch (error) {}
    }
    document.documentElement.dataset.scene = id;
    sceneButtons.forEach((item) =>
      item.setAttribute("aria-pressed", String(item.dataset.scene === id)),
    );
    sceneNames.forEach((el) => {
      el.textContent = name || id;
    });
    document.querySelectorAll(".scene-card[data-scene]").forEach((card) => {
      card.classList.toggle("is-selected", card.dataset.scene === id);
    });
    const closingBg = document.querySelector(".closing-bg");
    if (closingBg) closingBg.src = `/pomora/about/media/closing/live-${id}.webp`;
    if (heroVisible) startScene(id, false);
    else if (previewVisible) startPreviewScene(id);
  }

  if (canvas && scenes) {
    const knownScenes = new Set(
      [...sceneButtons, ...document.querySelectorAll(".scene-card[data-scene]")].map(
        (el) => el.dataset.scene,
      ),
    );
    let savedScene = null;
    try {
      savedScene = localStorage.getItem("pomoraLandingScene");
    } catch (error) {}
    if (savedScene && knownScenes.has(savedScene) && savedScene !== "ocean") {
      currentScene = savedScene;
      document.documentElement.dataset.scene = savedScene;
      sceneButtons.forEach((item) =>
        item.setAttribute("aria-pressed", String(item.dataset.scene === savedScene)),
      );
      const savedName =
        [...sceneButtons, ...document.querySelectorAll(".scene-card[data-scene]")].find(
          (el) => el.dataset.scene === savedScene,
        )?.dataset.name;
      if (savedName)
        sceneNames.forEach((el) => {
          el.textContent = savedName;
        });
      document.querySelectorAll(".scene-card[data-scene]").forEach((card) => {
        card.classList.toggle("is-selected", card.dataset.scene === savedScene);
      });
      const closingBg = document.querySelector(".closing-bg");
      if (closingBg) closingBg.src = `/pomora/about/media/closing/live-${savedScene}.webp`;
    }
    sceneRunning = true;
    try {
      scenes.start(currentScene, {}, canvas);
    } catch (error) {
      /* The poster stays behind the canvas. */
    }
    window.setTimeout(() => canvas.classList.add("is-live"), 420);

    sceneButtons.forEach((button) => {
      const prewarm = () => {
        if (typeof scenes.ensure === "function") scenes.ensure(button.dataset.scene).catch(() => {});
      };
      button.addEventListener("mouseenter", prewarm);
      button.addEventListener("focus", prewarm);
      button.addEventListener("click", () => {
        if (button.getAttribute("aria-pressed") === "true") return;
        selectScene(button.dataset.scene, button.dataset.name, true);
      });
    });

    /* Pause the hero loop while it is off-screen; restart on return.
       stop() also clears the canvas, leaving the poster behind it. The
       preview stage below shares the one-canvas engine, so visibility of
       both is funnelled through syncSceneCanvas. */
    if ("IntersectionObserver" in window) {
      const heroObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          heroVisible = entry.isIntersecting;
          syncSceneCanvas();
        },
        { threshold: 0 },
      );
      // Observe the hero section, not the canvas: core.stop() sets the
      // canvas to display:none, and a display:none element can never
      // intersect again — the restart branch would never fire.
      heroObserver.observe(canvas.parentElement || canvas);
    }
  }

  /* Hand the picked scene to the app so it opens in that scene. Only a
     scene the visitor actually chose is written — browsing the page
     never overwrites a saved preference. */
  document.querySelectorAll('a[href="/pomora/"]').forEach((link) => {
    link.addEventListener("click", () => {
      if (!pickedScene) return;
      try {
        localStorage.setItem(
          "sceneLibraryState",
          JSON.stringify({ sceneId: pickedScene, sceneOptions: {}, sceneBgColor: "" }),
        );
      } catch (error) {}
    });
  });

  /* Live showcase driver. The markup/styles are the app's own (see the
     provenance note in index.html); the behaviour mirrors timer.js (clock),
     study-panel.js (tray: link, drawer, add grammar, undo) and focus-mode.js
     (Space/R/D/T guards), over sample tasks. Nothing reads or writes app
     storage — a visitor's real Pomora is untouched. */
  const liveApp = document.querySelector("[data-live-app]");
  if (liveApp) {
    const $ = (sel) => liveApp.querySelector(sel);
    const $$ = (sel) => [...liveApp.querySelectorAll(sel)];
    const esc = (t) =>
      String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const DURATIONS = { focus: 25 * 60, short: 5 * 60, long: 15 * 60 };
    const fmtClock = (s) => {
      const v = Math.max(0, Math.ceil(s));
      return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
    };
    const fmtMins = (m) => {
      m = Math.round(m || 0);
      if (m <= 0) return "";
      if (m < 60) return `${m}m`;
      const h = Math.floor(m / 60);
      const r = m % 60;
      return r ? `${h}h ${r}m` : `${h}h`;
    };

    const liveTasks = [
      { id: "live-t1", title: "Read chapter 4: cell signalling", subject: "Biology", estimate: 40, logged: 0, done: false },
      { id: "live-t2", title: "Practice integration questions", subject: "Mathematics", estimate: 25, logged: 0, done: false },
      { id: "live-t3", title: "Review wave interference", subject: "Physics", estimate: 25, logged: 0, done: false },
    ];
    let liveMode = "focus";
    let liveRemaining = DURATIONS.focus;
    let liveRunning = false;
    let liveEndAt = 0;
    let liveTicker = null;
    let liveStartedAt = 0;
    let liveLinkedId = null;
    let liveOpenId = null;
    let liveFocus = false;
    let liveTrayCollapsed = false;
    let liveTodaySessions = 0;
    let liveTodayMinutes = 0;
    let liveUndoTimer = null;
    let liveUndoTaskId = null;
    let pipDisplay = null;
    let liveInView = false;

    const linkedTask = () => liveTasks.find((t) => t.id === liveLinkedId && !t.done) || null;
    const elapsedMins = () =>
      liveRunning ? Math.max(0, (Date.now() - liveStartedAt) / 60000) : 0;
    const commitElapsed = () => {
      if (!liveStartedAt) return;
      const mins = (Date.now() - liveStartedAt) / 60000;
      const task = linkedTask();
      if (task && liveMode === "focus") task.logged += mins;
      liveStartedAt = 0;
    };

    const liveDisplay = $("[data-live-display]");
    const liveToggleLabel = $("[data-live-toggle-label]");
    const syncNoteCards = () => {
      document.querySelectorAll("[data-note-sync]").forEach((el) => {
        const kind = el.dataset.noteSync;
        const on =
          kind === "toggle" ? liveRunning : kind === "focus" ? liveFocus : liveTrayCollapsed;
        el.classList.toggle("is-active", on);
      });
    };
    const paintClock = () => {
      if (liveDisplay) liveDisplay.textContent = fmtClock(liveRemaining);
      if (pipDisplay) pipDisplay.textContent = fmtClock(liveRemaining);
      if (liveToggleLabel) liveToggleLabel.textContent = liveRunning ? "Pause" : "Start";
      const toggle = $("[data-live-toggle]");
      if (toggle) toggle.setAttribute("aria-label", liveRunning ? "Pause timer" : "Start timer");
      $$("[data-live-mode]").forEach((btn) => {
        const on = btn.dataset.liveMode === liveMode;
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-pressed", String(on));
      });
      syncNoteCards();
      paintNow();
    };
    const stopTicker = () => {
      if (liveTicker) window.clearInterval(liveTicker);
      liveTicker = null;
    };
    const tickLive = () => {
      liveRemaining = Math.max(0, (liveEndAt - Date.now()) / 1000);
      if (liveRemaining <= 0) {
        liveRemaining = 0;
        liveRunning = false;
        stopTicker();
        commitElapsed();
        if (liveMode === "focus") {
          liveTodaySessions++;
          liveTodayMinutes += DURATIONS.focus / 60;
        }
        paintToday();
      }
      paintClock();
    };
    const toggleLiveTimer = () => {
      if (liveRunning) {
        liveRemaining = Math.max(0, (liveEndAt - Date.now()) / 1000);
        liveRunning = false;
        stopTicker();
        commitElapsed();
      } else {
        if (liveRemaining <= 0) liveRemaining = DURATIONS[liveMode];
        liveEndAt = Date.now() + liveRemaining * 1000;
        liveStartedAt = Date.now() - (DURATIONS[liveMode] - liveRemaining) * 1000;
        liveRunning = true;
        stopTicker();
        liveTicker = window.setInterval(tickLive, 250);
      }
      paintClock();
      renderTasks();
    };
    const resetLiveTimer = () => {
      liveRunning = false;
      stopTicker();
      commitElapsed();
      liveRemaining = DURATIONS[liveMode];
      paintClock();
      renderTasks();
    };
    const setLiveMode = (mode) => {
      if (!DURATIONS[mode]) return;
      liveRunning = false;
      stopTicker();
      commitElapsed();
      liveMode = mode;
      liveRemaining = DURATIONS[mode];
      paintClock();
      renderTasks();
    };

    const nowFig = $("[data-live-now]");
    function paintNow() {
      const task = linkedTask();
      if (!nowFig) return;
      if (!task) {
        nowFig.textContent = "";
        return;
      }
      const mins = task.logged + (liveMode === "focus" ? elapsedMins() : 0);
      nowFig.textContent = fmtMins(mins);
    }
    const chip = $("[data-live-taskchip]");
    const chipTitle = $("[data-live-tasktitle]");
    const chipSubject = $("[data-live-tasksubject]");
    const doneBtn = $("[data-live-done]");
    const linkMenu = $("[data-live-linkmenu]");
    function paintCurrent() {
      const task = linkedTask();
      if (chipTitle) chipTitle.textContent = task ? task.title : "Choose a task";
      if (chipSubject) {
        chipSubject.hidden = !(task && task.subject);
        chipSubject.textContent = task ? task.subject : "";
      }
      if (chip) chip.classList.toggle("is-unlinked", !task);
      if (doneBtn) {
        doneBtn.hidden = !task;
        doneBtn.disabled = !task;
      }
      paintNow();
    }
    function renderLinkMenu() {
      if (!linkMenu) return;
      const items = liveTasks
        .filter((t) => !t.done)
        .map(
          (t) =>
            `<button type="button" class="task-link-item" data-live-link="${t.id}"><span class="task-line-dot" aria-hidden="true"></span><span>${esc(t.title)}${t.subject ? ` · ${esc(t.subject)}` : ""}</span></button>`,
        )
        .join("");
      linkMenu.innerHTML =
        items +
        `<button type="button" class="task-link-item" data-live-link=""><span>No task</span></button>`;
    }
    function setLinked(id) {
      liveLinkedId = id || null;
      paintCurrent();
      renderTasks();
      renderLinkMenu();
    }
    function taskRow(t) {
      const open = liveOpenId === t.id;
      const drawer = open
        ? `<div class="tools-facts">
             <span class="tools-fact"><em>Planned</em><b>${t.estimate ? `${t.estimate}m` : "—"}</b></span>
             <span class="tools-fact"><em>Subject</em><b>${esc(t.subject || "—")}</b></span>
             <span class="tools-fact"><em>Logged</em><b>${fmtMins(t.logged) || "0m"}</b></span>
             <span class="tools-fact"><em>Due</em><b>—</b></span>
           </div>
           <div class="tools-drawer-acts">
             <button type="button" class="tools-drawer-btn is-primary" data-live-start="${t.id}">Start</button>
             <button type="button" class="tools-drawer-btn" data-live-complete="${t.id}">${t.done ? "Reopen" : "Complete"}</button>
           </div>`
        : "";
      return `<li class="tools-task${t.id === liveLinkedId ? " is-linked" : ""}${t.done ? " is-done" : ""}${open ? " is-open" : ""}" data-live-task="${t.id}">
        <div class="tools-task-row">
          <label class="tools-task-check-wrap"><input type="checkbox" class="tools-task-check" data-live-check="${t.id}" ${t.done ? "checked" : ""} aria-label="Mark ${esc(t.title)} complete" /></label>
          <button type="button" class="tools-task-name" data-live-open="${t.id}" aria-expanded="${String(open)}"><span class="tools-task-t">${esc(t.title)}</span></button>
        </div>
        ${drawer}
      </li>`;
    }
    const liveAllow =
      "[data-live-toggle],[data-live-reset],[data-live-mode],[data-live-tab],[data-live-collapse],[data-live-focusbtn],[data-live-dfexit],[data-live-tabview]";
    function applyLiveLimits() {
      liveApp.querySelectorAll("button, input, select, textarea").forEach((el) => {
        el.disabled = !el.matches(liveAllow);
      });
    }
    function renderTasks() {
      const list = $("[data-live-tasklist]");
      const doneList = $("[data-live-donelist]");
      const doneGroup = $("[data-live-donegroup]");
      const open = liveTasks.filter((t) => !t.done);
      const done = liveTasks.filter((t) => t.done);
      if (list) list.innerHTML = open.map(taskRow).join("");
      if (doneList) doneList.innerHTML = done.map(taskRow).join("");
      if (doneGroup) doneGroup.hidden = done.length === 0;
      const dc = $("[data-live-donecount]");
      if (dc) dc.textContent = String(done.length);
      const count = $("[data-live-count]");
      if (count) count.textContent = `${open.length} queued`;
      paintCurrent();
      applyLiveLimits();
    }
    function completeTask(id, withUndo) {
      const t = liveTasks.find((x) => x.id === id);
      if (!t) return;
      t.done = !t.done;
      if (t.done && liveLinkedId === id) liveLinkedId = null;
      if (liveOpenId === id && t.done) liveOpenId = null;
      renderTasks();
      renderLinkMenu();
      if (withUndo && t.done) showUndo(id);
    }
    const undoBar = $("[data-live-undo]");
    const undoText = $("[data-live-undotext]");
    function showUndo(id) {
      liveUndoTaskId = id;
      const t = liveTasks.find((x) => x.id === id);
      if (undoText) undoText.textContent = t ? `Completed “${t.title}”` : "Task completed";
      if (undoBar) undoBar.hidden = false;
      window.clearTimeout(liveUndoTimer);
      liveUndoTimer = window.setTimeout(() => {
        if (undoBar) undoBar.hidden = true;
      }, 7000);
    }
    if (undoBar) {
      undoBar.addEventListener("mouseenter", () => window.clearTimeout(liveUndoTimer));
      undoBar.addEventListener("focusin", () => window.clearTimeout(liveUndoTimer));
      undoBar.addEventListener("mouseleave", () =>
        showUndo(liveUndoTaskId || liveLinkedId),
      );
    }
    const undoBtn = $("[data-live-undobtn]");
    if (undoBtn)
      undoBtn.addEventListener("click", () => {
        if (liveUndoTaskId) completeTask(liveUndoTaskId, false);
        if (undoBar) undoBar.hidden = true;
      });

    const toolsEl = $("[data-live-tools]");
    const tabBtn = $("[data-live-tab]");
    function setTrayCollapsed(collapsed, focusTab) {
      liveTrayCollapsed = collapsed;
      if (toolsEl) {
        toolsEl.classList.toggle("is-collapsed", collapsed);
        if (!collapsed) toolsEl.classList.remove("is-peeking");
      }
      liveApp.classList.toggle("is-tray-collapsed", collapsed);
      if (tabBtn) tabBtn.setAttribute("aria-expanded", String(!collapsed));
      syncNoteCards();
      if (collapsed && focusTab && tabBtn) tabBtn.focus();
    }
    if (tabBtn) {
      tabBtn.addEventListener("click", () => setTrayCollapsed(false, false));
      tabBtn.addEventListener("mouseenter", () => {
        if (liveTrayCollapsed && toolsEl) toolsEl.classList.add("is-peeking");
      });
      tabBtn.addEventListener("mouseleave", () => {
        if (toolsEl) toolsEl.classList.remove("is-peeking");
      });
    }
    const collapseBtn = $("[data-live-collapse]");
    if (collapseBtn)
      collapseBtn.addEventListener("click", () => setTrayCollapsed(true, true));

    const dfExit = $("[data-live-dfexit]");
    const focusBtn = $("[data-live-focusbtn]");
    function setFocusMode(on) {
      liveFocus = on;
      liveApp.classList.toggle("is-focus", on);
      if (focusBtn) focusBtn.setAttribute("aria-pressed", String(on));
      if (dfExit) {
        dfExit.hidden = !on;
        dfExit.setAttribute("aria-pressed", String(on));
      }
      syncNoteCards();
    }
    if (focusBtn) focusBtn.addEventListener("click", () => setFocusMode(!liveFocus));
    if (dfExit) dfExit.addEventListener("click", () => setFocusMode(false));

    const notesBtn = $("[data-live-notesbtn]");
    const notesPanel = $("[data-live-notespanel]");
    function setNotesOpen(on) {
      if (notesPanel) notesPanel.hidden = !on;
      if (notesBtn) notesBtn.setAttribute("aria-expanded", String(on));
      if (on) {
        const ta = $("[data-live-notestext]");
        if (ta) ta.focus();
      }
    }
    if (notesBtn)
      notesBtn.addEventListener("click", () =>
        setNotesOpen(notesPanel ? notesPanel.hidden : false),
      );

    const soundBtn = $("[data-live-sound]");
    if (soundBtn)
      soundBtn.addEventListener("click", () => {
        const on = soundBtn.getAttribute("aria-expanded") !== "true";
        soundBtn.setAttribute("aria-expanded", String(on));
        if (toolsEl) toolsEl.classList.toggle("is-sound-on", on);
      });

    if (chip)
      chip.addEventListener("click", () => {
        if (!linkMenu) return;
        const open = linkMenu.classList.toggle("open");
        chip.setAttribute("aria-expanded", String(open));
        if (open) renderLinkMenu();
      });
    if (linkMenu)
      linkMenu.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-live-link]");
        if (!btn) return;
        setLinked(btn.dataset.liveLink || null);
        linkMenu.classList.remove("open");
        if (chip) chip.setAttribute("aria-expanded", "false");
      });

    liveApp.addEventListener("click", (e) => {
      const openBtn = e.target.closest("[data-live-open]");
      if (openBtn) {
        liveOpenId = liveOpenId === openBtn.dataset.liveOpen ? null : openBtn.dataset.liveOpen;
        renderTasks();
        return;
      }
      const startBtn = e.target.closest("[data-live-start]");
      if (startBtn) {
        setLinked(startBtn.dataset.liveStart);
        if (!liveRunning) toggleLiveTimer();
        return;
      }
      const completeBtn = e.target.closest("[data-live-complete]");
      if (completeBtn) {
        completeTask(completeBtn.dataset.liveComplete, true);
      }
    });
    liveApp.addEventListener("change", (e) => {
      const check = e.target.closest("[data-live-check]");
      if (check) completeTask(check.dataset.liveCheck, true);
    });
    if (doneBtn) doneBtn.addEventListener("click", () => {
      if (liveLinkedId) completeTask(liveLinkedId, true);
    });

    const tabViews = $$("[data-live-tabview]");
    function setLiveView(name) {
      tabViews.forEach((b) => {
        const on = b.dataset.liveTabview === name;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      });
      $$("[data-live-pane]").forEach((p) => {
        p.hidden = p.dataset.livePane !== name;
      });
    }
    tabViews.forEach((b) => b.addEventListener("click", () => setLiveView(b.dataset.liveTabview)));
    const tabList = $(".tools-view-tabs");
    if (tabList)
      tabList.addEventListener("keydown", (e) => {
        const names = ["tasks", "plan", "today"];
        const cur = tabViews.findIndex((b) => b.getAttribute("aria-selected") === "true");
        let next = null;
        if (e.key === "ArrowRight") next = (cur + 1) % 3;
        else if (e.key === "ArrowLeft") next = (cur + 2) % 3;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = 2;
        if (next === null) return;
        e.preventDefault();
        setLiveView(names[next]);
        tabViews[next].focus();
      });

    function paintToday() {
      const today = $("[data-live-today]");
      const pane = $("[data-live-todaycontent]");
      const text =
        liveTodaySessions > 0
          ? `${liveTodaySessions} ${liveTodaySessions === 1 ? "session" : "sessions"} · ${fmtMins(liveTodayMinutes)} studied today`
          : "";
      if (today) today.textContent = text;
      if (pane)
        pane.innerHTML =
          liveTodaySessions > 0
            ? `<p class="tools-empty">${esc(text)}</p>`
            : `<p class="tools-empty">Nothing logged yet today.</p>`;
    }

    const addForm = $("[data-live-addform]");
    const addInput = $("[data-live-addinput]");
    const addBtn = $("[data-live-addbtn]");
    const subjectSelect = $("[data-live-subject]");
    if (addInput)
      addInput.addEventListener("input", () => {
        if (addBtn) addBtn.disabled = !addInput.value.trim();
      });
    if (addInput)
      addInput.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          addInput.value = "";
          if (addBtn) addBtn.disabled = true;
        }
      });
    if (addForm)
      addForm.addEventListener("submit", (e) => {
        e.preventDefault();
        let title = (addInput && addInput.value.trim()) || "";
        if (!title) return;
        let estimate = 0;
        const est = title.match(/\b(\d+)\s*h(?:\s*(\d+)\s*m)?\b/i) || title.match(/\b(\d+)\s*m\b/i);
        if (est) {
          estimate = title.toLowerCase().includes("h")
            ? Number(est[1]) * 60 + Number(est[2] || 0)
            : Number(est[1]);
          title = title.replace(est[0], "").trim();
        }
        let subject = subjectSelect ? subjectSelect.value : "";
        const subjects = subjectSelect
          ? [...subjectSelect.options].map((o) => o.value).filter(Boolean)
          : [];
        const at = title.indexOf("@");
        if (at >= 0) {
          const rest = title.slice(at + 1);
          const hit = subjects
            .filter((s) => rest.toLowerCase().startsWith(s.toLowerCase()))
            .sort((a, b) => b.length - a.length)[0];
          if (hit) {
            subject = hit;
            title = (title.slice(0, at) + rest.slice(hit.length)).trim();
          }
        }
        if (!title) title = "Untitled task";
        const task = {
          id: `live-t${Date.now()}`,
          title,
          subject,
          estimate,
          logged: 0,
          done: false,
        };
        liveTasks.unshift(task);
        liveOpenId = task.id;
        renderTasks();
        renderLinkMenu();
        const row = liveApp.querySelector(`[data-live-task="${task.id}"]`);
        if (row) {
          row.classList.add("is-new");
          window.setTimeout(() => row.classList.remove("is-new"), 1600);
        }
        if (addInput) {
          addInput.value = "";
          if (addBtn) addBtn.disabled = true;
          addInput.focus();
        }
      });

    const toggleBtn = $("[data-live-toggle]");
    if (toggleBtn) toggleBtn.addEventListener("click", toggleLiveTimer);
    const resetBtn = $("[data-live-reset]");
    if (resetBtn) resetBtn.addEventListener("click", resetLiveTimer);
    $$("[data-live-mode]").forEach((b) =>
      b.addEventListener("click", () => setLiveMode(b.dataset.liveMode)),
    );
    const pipBtn = $("[data-live-pip]");
    if (pipBtn)
      pipBtn.addEventListener("click", async () => {
        if (!("documentPictureInPicture" in window)) return;
        try {
          const win = await window.documentPictureInPicture.requestWindow({ width: 280, height: 180 });
          win.document.body.style.cssText =
            "margin:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:#0a1222;color:#fff;font-family:Manrope,system-ui,sans-serif";
          pipDisplay = win.document.createElement("div");
          pipDisplay.style.cssText = "font-size:52px;font-weight:800;font-variant-numeric:tabular-nums";
          pipDisplay.textContent = fmtClock(liveRemaining);
          const b = win.document.createElement("button");
          b.textContent = liveRunning ? "Pause" : "Start";
          b.style.cssText =
            "padding:10px 22px;border:0;border-radius:8px;background:#6265f0;color:#fff;font-weight:600;cursor:pointer";
          b.addEventListener("click", () => {
            toggleLiveTimer();
            b.textContent = liveRunning ? "Pause" : "Start";
          });
          win.document.body.append(pipDisplay, b);
          win.addEventListener("pagehide", () => {
            pipDisplay = null;
          });
        } catch {
          pipDisplay = null;
        }
      });

    /* Keyboard surface — same guards as focus-mode.js */
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        (entries) => {
          liveInView = Boolean(entries[0] && entries[0].isIntersecting);
        },
        { threshold: 0.2 },
      ).observe(liveApp);
    } else {
      liveInView = true;
    }
    document.addEventListener("keydown", (event) => {
      if (!liveInView || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target && target.closest && target.closest("input, textarea, select, [contenteditable]")) return;
      if (target && target.closest && target.closest("button, a")) return;
      const key = event.key;
      if (key === " " || key === "Spacebar") {
        event.preventDefault();
        toggleLiveTimer();
      } else if (key === "r" || key === "R") {
        resetLiveTimer();
      } else if (key === "d" || key === "D") {
        setFocusMode(!liveFocus);
      } else if (key === "t" || key === "T") {
        setTrayCollapsed(!liveTrayCollapsed, liveTrayCollapsed);
      } else if (key === "Escape") {
        if (linkMenu && linkMenu.classList.contains("open")) {
          linkMenu.classList.remove("open");
          if (chip) chip.setAttribute("aria-expanded", "false");
        } else if (notesPanel && !notesPanel.hidden) {
          setNotesOpen(false);
        } else if (liveOpenId) {
          liveOpenId = null;
          renderTasks();
        } else if (!liveTrayCollapsed) {
          setTrayCollapsed(true, true);
        }
      }
    });

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        (entries) => {
          previewVisible = Boolean(entries[0] && entries[0].isIntersecting);
          syncSceneCanvas();
        },
        { threshold: 0.15 },
      ).observe(liveApp);
    }

    renderTasks();
    renderLinkMenu();
    paintCurrent();
    paintClock();
    paintToday();
    /* Start collapsed: the stage opens on the clock alone instead of the
       panel burying the countdown. */
    setTrayCollapsed(true, false);
    /* The preview is a working miniature over sample tasks: the clock
       auto-runs and its controls (pointer and Space/R/D/T) work, but the
       parts that would make it a complete app — adding/completing tasks,
       notes, subject, sound, PiP — stay inert, so there is a reason to
       open Pomora itself. Nothing reads or writes real Pomora data. */
    toggleLiveTimer();
    applyLiveLimits();
  }

  /* Scene filmstrip — transform track with spring physics (Apple-style):
     the track follows the pointer 1:1 while dragging, release velocity is
     handed to the spring, momentum is projected (exponential decay, the
     Designing Fluid Interfaces formula) to pick the landing card, and every
     animation starts from the live presentation value so it can be grabbed
     and reversed mid-flight. Cloned sets at both ends make the loop
     seamless. Auto-advance pauses on hover/focus/drag/wheel/touch and never
     runs under reduced motion. */
  const strip = document.querySelector("[data-filmstrip]");
  const track = document.querySelector("[data-filmstrip-track]");
  const arrows = [...document.querySelectorAll("[data-strip]")];
  if (strip && track) {
    const originals = [...track.querySelectorAll(".scene-card[data-scene]")];
    const setCount = originals.length;
    const makeClone = (card) => {
      const clone = card.cloneNode(true);
      clone.classList.remove("is-selected");
      clone.setAttribute("aria-hidden", "true");
      const img = clone.querySelector("img");
      if (img) img.alt = "";
      return clone;
    };
    originals.forEach((card) => track.appendChild(makeClone(card)));
    [...originals].reverse().forEach((card) => track.insertBefore(makeClone(card), track.firstChild));
    const allCards = [...track.querySelectorAll(".scene-card")];

    const gapPx = () => parseFloat(getComputedStyle(track).columnGap) || 18;
    const unit = () => {
      const card = allCards[setCount];
      return card ? card.getBoundingClientRect().width + gapPx() : strip.clientWidth * 0.8;
    };
    const setWidth = () => unit() * setCount;
    const xForIndex = (i) => -(i - setCount) * unit();
    const indexFromX = (x) => setCount - x / unit();
    const nearestIndex = (x) => Math.round(indexFromX(x));

    let x = 0; // current track translateX (px)
    let velocity = 0; // px/s
    let springTarget = null;
    let rafId = null;
    let lastT = 0;
    let dragging = false;

    const wrapX = () => {
      const w = setWidth();
      if (!w) return;
      // Keep the float index inside [setCount, 2*setCount): crossing into a
      // clone set is pixel-identical content, so the jump is invisible.
      let guard = 0;
      while (indexFromX(x) >= setCount * 2 && guard++ < 4) {
        x += w;
        if (springTarget !== null) springTarget += w;
      }
      guard = 0;
      while (indexFromX(x) < setCount && guard++ < 4) {
        x -= w;
        if (springTarget !== null) springTarget -= w;
      }
    };
    const render = () => {
      wrapX();
      track.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
    };
    const stopSpring = () => {
      springTarget = null;
      velocity = 0;
    };
    /* One loop owns the track: spring physics while settling, otherwise a
       continuous slow drift (the marquee) that never stops while the strip
       is on screen and nobody is interacting with it. Speed ramps back in
       after a settle/pause instead of jumping to full drift velocity. */
    let pointerHeld = false;
    let autoRamp = 0;
    let wakeTimer = null;
    const autoSpeed = () => unit() * 0.2; // a fifth of a card per second
    const autoShouldRun = () =>
      !reduced &&
      stripInView &&
      !hovered &&
      !focused &&
      !dragging &&
      !pointerHeld &&
      !document.hidden &&
      Date.now() >= resumeAt;
    function frame(now) {
      rafId = null;
      if (dragging || pointerHeld) return;
      const dtMs = lastT ? Math.min(50, now - lastT) : 16.7;
      lastT = now;
      const dt = dtMs / 1000;
      if (springTarget !== null) {
        // Critically damped by default (response ~0.4s); a flick that
        // arrives with real velocity gets slight under-damping, like iOS.
        const stiffness = 246;
        const ratio = Math.abs(velocity) > 350 ? 0.88 : 1.0;
        const damping = 2 * Math.sqrt(stiffness) * ratio;
        const accel = stiffness * (springTarget - x) - damping * velocity;
        velocity += accel * dt;
        x += velocity * dt;
        render();
        if (Math.abs(springTarget - x) < 0.4 && Math.abs(velocity) < 8) {
          x = springTarget;
          velocity = 0;
          springTarget = null;
          autoRamp = 0;
          render();
        } else {
          rafId = requestAnimationFrame(frame);
          return;
        }
      }
      if (autoShouldRun()) {
        autoRamp = Math.min(1, autoRamp + dt / 0.7);
        x -= autoSpeed() * dt * (0.25 + 0.75 * autoRamp);
        render();
        rafId = requestAnimationFrame(frame);
        return;
      }
      autoRamp = 0;
      if (
        !reduced &&
        stripInView &&
        !hovered &&
        !focused &&
        !document.hidden &&
        Date.now() < resumeAt
      ) {
        wakeTimer = window.setTimeout(() => {
          wakeTimer = null;
          kickLoop();
        }, Math.max(60, resumeAt - Date.now()));
      }
    }
    function kickLoop() {
      if (rafId) return;
      lastT = 0;
      rafId = requestAnimationFrame(frame);
    }
    const springTo = (targetX, startVelocity) => {
      if (reduced) {
        stopSpring();
        x = targetX;
        render();
        return;
      }
      springTarget = targetX;
      velocity = startVelocity || 0;
      kickLoop();
    };
    const goToIndex = (i, startVelocity) => {
      const clamped = Math.max(0, Math.min(allCards.length - 1, i));
      springTo(xForIndex(clamped), startVelocity);
    };
    const settleFrom = (releaseVelocity) => {
      const decelerationRate = 0.998;
      const projected = reduced
        ? x
        : x + (releaseVelocity / 1000) * (decelerationRate / (1 - decelerationRate));
      const clamped = Math.max(
        -unit() * 2,
        Math.min(unit() * 2, projected - x),
      );
      goToIndex(nearestIndex(x + clamped), reduced ? 0 : releaseVelocity);
    };

    render();

    let hovered = false;
    let focused = false;
    let stripInView = false;
    let resumeAt = 0;
    const pauseAuto = (ms) => {
      resumeAt = Date.now() + ms;
    };
    arrows.forEach((b) => (b.disabled = false));
    arrows.forEach((button) => {
      button.addEventListener("click", () => {
        goToIndex(nearestIndex(x) + Number(button.dataset.strip));
        pauseAuto(2500);
      });
    });

    if (!reduced && "IntersectionObserver" in window) {
      new IntersectionObserver(
        (entries) => {
          stripInView = Boolean(entries[0] && entries[0].isIntersecting);
          if (stripInView) kickLoop();
        },
        { threshold: 0.05 },
      ).observe(strip);
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) kickLoop();
      });
    }

    strip.addEventListener("mouseenter", () => {
      hovered = true;
    });
    strip.addEventListener("mouseleave", () => {
      hovered = false;
      pauseAuto(0);
      kickLoop();
    });
    strip.addEventListener("focusin", () => {
      focused = true;
    });
    strip.addEventListener("focusout", () => {
      focused = false;
      pauseAuto(0);
      kickLoop();
    });

    let dragPointerId = null;
    let dragStartClientX = 0;
    let dragStartClientY = 0;
    let dragStartX = 0;
    let dragActive = false;
    let dragMoved = 0;
    let suppressClick = false;
    let samples = [];
    const sampleVelocity = () => {
      const now = performance.now();
      samples = samples.filter((s) => now - s.t < 120);
      samples.push({ t: now, x });
      if (samples.length < 2) return 0;
      const first = samples[0];
      const last = samples[samples.length - 1];
      if (last.t <= first.t) return 0;
      return ((last.x - first.x) / (last.t - first.t)) * 1000;
    };
    const endDrag = (commit, releaseVelocity) => {
      pointerHeld = false;
      if (!dragging) return;
      dragging = false;
      dragActive = false;
      dragPointerId = null;
      strip.classList.remove("is-dragging");
      if (dragMoved > 8) {
        suppressClick = true;
        window.setTimeout(() => {
          suppressClick = false;
        }, 80);
      }
      pauseAuto(2500);
      if (commit) settleFrom(releaseVelocity || 0);
      else kickLoop();
    };
    strip.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      dragPointerId = event.pointerId;
      dragStartClientX = event.clientX;
      dragStartClientY = event.clientY;
      dragStartX = x;
      dragMoved = 0;
      samples = [{ t: performance.now(), x }];
      pointerHeld = true;
      stopSpring();
    });
    strip.addEventListener("pointermove", (event) => {
      if (dragPointerId === null || event.pointerId !== dragPointerId) return;
      const dx = event.clientX - dragStartClientX;
      const dy = event.clientY - dragStartClientY;
      if (!dragActive) {
        if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
        dragActive = true;
        dragging = true;
        stopSpring();
        strip.classList.add("is-dragging");
        try {
          strip.setPointerCapture(event.pointerId);
        } catch (error) {}
      }
      dragMoved = Math.max(dragMoved, Math.abs(dx));
      x = dragStartX + dx;
      velocity = sampleVelocity();
      render();
    });
    strip.addEventListener("pointerup", (event) => {
      if (event.pointerId !== dragPointerId) return;
      const wasDragging = dragging;
      endDrag(wasDragging, velocity);
      dragPointerId = null;
    });
    strip.addEventListener("pointercancel", (event) => {
      if (event.pointerId !== dragPointerId) return;
      endDrag(dragging, 0);
      dragPointerId = null;
    });
    strip.addEventListener(
      "click",
      (event) => {
        if (suppressClick) {
          event.preventDefault();
          event.stopPropagation();
          suppressClick = false;
        }
      },
      true,
    );

    let wheelTimer = null;
    let wheelVelocity = 0;
    strip.addEventListener(
      "wheel",
      (event) => {
        let dx = event.deltaX;
        if (event.shiftKey && !dx) dx = event.deltaY;
        if (!dx || Math.abs(dx) < Math.abs(event.deltaY) * 0.5) return;
        event.preventDefault();
        pauseAuto(2000);
        stopSpring();
        if (event.deltaMode === 1) dx *= 16;
        if (event.deltaMode === 2) dx *= unit();
        x -= dx;
        wheelVelocity = -dx * 60;
        velocity = wheelVelocity;
        render();
        window.clearTimeout(wheelTimer);
        wheelTimer = window.setTimeout(() => settleFrom(velocity), 120);
      },
      { passive: false },
    );

    strip.addEventListener("keydown", (event) => {
      const idx = nearestIndex(x);
      if (event.key === "ArrowRight") {
        event.preventDefault();
        goToIndex(idx + 1);
        pauseAuto(2500);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goToIndex(idx - 1);
        pauseAuto(2500);
      } else if (event.key === "Home") {
        event.preventDefault();
        goToIndex(setCount);
      } else if (event.key === "End") {
        event.preventDefault();
        goToIndex(setCount * 2 - 1);
      }
    });

    allCards.forEach((card) => {
      card.addEventListener("click", () => {
        selectScene(card.dataset.scene, card.dataset.name, true);
        window.scrollTo({ top: 0, behavior: motion });
      });
    });

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        stopSpring();
        x = xForIndex(nearestIndex(x));
        render();
      }, 120);
    });
  }

  const revealEls = document.querySelectorAll(
    ".section-heading, .app-shot, .room-notes, .themes-head-inner, .filmstrip-top, .showcase, .plan-facts, .closing-inner",
  );
  revealEls.forEach((el) => el.classList.add("reveal"));
  if (!reduced && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    revealEls.forEach((el) => observer.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-visible"));
  }
})();
