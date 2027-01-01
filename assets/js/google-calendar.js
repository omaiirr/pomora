const GoogleCalendar = (() => {
  "use strict";

  const CLIENT_ID = "768106454627-iven571ueaembtbgo34dtpmcrui29oog.apps.googleusercontent.com";
  const ROOT = "https://www.googleapis.com/calendar/v3";
  const READ = "https://www.googleapis.com/auth/calendar.events.readonly";
  const LIST = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
  const WRITE = "https://www.googleapis.com/auth/calendar.events";
  const CACHE_MS = 120_000;
  const SESSION_KEY = "pomoraGoogleSession";
  const EVENT_FIELDS = "id,etag,summary,description,location,colorId,start,end,status,eventType,recurringEventId,recurrence,organizer(self),attendeesOmitted,attendees,locked,htmlLink,extendedProperties(private),reminders,transparency,visibility,attachments,conferenceData";
  const writable = (entry) => ["owner", "writer", "writerWithoutPrivateAccess"].includes(entry?.accessRole);

  let identityScript;
  function loadIdentity() {
    if (window.google?.accounts?.oauth2) return Promise.resolve(window.google.accounts.oauth2);
    identityScript ||= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.onload = () => window.google?.accounts?.oauth2
        ? resolve(window.google.accounts.oauth2)
        : reject(new Error("Google Identity Services unavailable"));
      script.onerror = reject;
      document.head.append(script);
    }).catch((error) => {
      identityScript = null;
      throw error;
    });
    return identityScript;
  }

  const eventsPath = (calendarId) => "/calendars/" + encodeURIComponent(calendarId) + "/events";
  const eventPath = (ref) => eventsPath(ref.calendarId) + "/" + encodeURIComponent(ref.eventId);
  const viewId = (calendarId, eventId) => encodeURIComponent(calendarId) + "/" + encodeURIComponent(eventId);

  async function api(path, accessToken, { signal, method = "GET", body, etag } = {}) {
    const headers = { Authorization: "Bearer " + accessToken };
    if (body) headers["Content-Type"] = "application/json";
    if (etag) headers["If-Match"] = etag;
    const response = await fetch(ROOT + path, {
      method, headers, signal: signal || AbortSignal.timeout(15_000),
      body: body && JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      const error = new Error("Google Calendar request failed");
      error.status = response.status;
      error.reason = detail?.error?.errors?.[0]?.reason;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  }

  async function pages(path, params, accessToken, signal) {
    const items = [];
    do {
      const page = await api(path + "?" + params, accessToken, { signal });
      items.push(...(page.items || []));
      if (page.nextPageToken) params.set("pageToken", page.nextPageToken);
      else params.delete("pageToken");
    } while (params.has("pageToken"));
    return items;
  }

  function calendarList(accessToken, signal) {
    return pages("/users/me/calendarList", new URLSearchParams({
      fields: "nextPageToken,items(id,summary,summaryOverride,primary,accessRole,backgroundColor)", maxResults: 250,
    }), accessToken, signal);
  }

  function dateParts(entry) {
    if (entry?.date) return { date: entry.date, time: "" };
    const date = new Date(entry?.dateTime);
    if (!Number.isFinite(date.getTime())) return { date: "", time: "" };
    const pad = (part) => String(part).padStart(2, "0");
    return { date: PlannerCalendar.dayISO(date), time: pad(date.getHours()) + ":" + pad(date.getMinutes()) };
  }

  function shiftDay(day, amount) {
    const date = new Date(day + "T12:00:00Z");
    date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
  }

  function scheduleOf(item) {
    const start = dateParts(item.start);
    const end = dateParts(item.end);
    return {
      date: start.date, start: start.time, end: end.time,
      endDate: item.start?.date && end.date ? shiftDay(end.date, -1) : (end.date || start.date),
    };
  }

  function localInstant(day, time) {
    const value = day + "T" + time;
    const date = new Date(value);
    const nominal = Date.parse(value + "Z");
    const offsets = [-1, 0, 1].map((delta) =>
      new Date(nominal + delta * 86_400_000).getTimezoneOffset());
    const matches = [...new Set(offsets)].filter((offset) => {
      const candidate = dateParts({ dateTime: new Date(nominal + offset * 60_000) });
      return candidate.date === day && candidate.time === time;
    });
    if (matches.length !== 1 || !Number.isFinite(date.getTime())) {
      throw new Error("Choose an unambiguous time. This time repeats or does not exist in your time zone.");
    }
    return date.toISOString();
  }

  function dateFields(draft, original) {
    const previous = original && scheduleOf(original);
    const { date, start, end } = draft;
    const endDay = draft.endDate || date;
    if (endDay < date) throw new Error("The end date has to be on or after the start date.");
    if (!start) {
      const exclusive = shiftDay(endDay, 1);
      if (exclusive.length !== 10) throw new Error("Choose an earlier end date.");
      return { start: { date }, end: { date: exclusive } };
    }
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const startValue = previous?.date === date && previous.start === start
      ? original.start : { dateTime: localInstant(date, start), timeZone: original?.start?.timeZone || zone };
    if (!end && endDay !== date) throw new Error("Add an end time when the event ends on another day.");
    const endValue = end && previous?.endDate === endDay && previous.end === end
      ? original.end
      : {
          dateTime: end ? localInstant(endDay, end)
            : new Date(Date.parse(startValue.dateTime) + 3_600_000).toISOString(),
          timeZone: original?.end?.timeZone || zone,
        };
    if (Date.parse(endValue.dateTime) <= Date.parse(startValue.dateTime)) {
      throw new Error("The end has to be after the start.");
    }
    return { start: startValue, end: endValue };
  }

  function manageable(item) {
    return Boolean(item.etag && item.organizer?.self && !item.locked &&
      !item.recurringEventId && !item.recurrence?.length && !item.attendees?.length &&
      !item.attendeesOmitted && (!item.eventType || item.eventType === "default"));
  }

  function canMoveToLocal(item, schedule) {
    const title = String(item.summary || "");
    if (!manageable(item) || schedule.date !== schedule.endDate) return false;
    if (!title || title.length > 140 || title.replace(/\s+/g, " ").trim() !== title) return false;
    if (item.status && item.status !== "confirmed") return false;
    if (item.start?.date) return true;
    return Boolean(schedule.start && schedule.end && schedule.end > schedule.start);
  }

  function moveExtras(item) {
    const extras = [];
    if (String(item.description || "").trim()) extras.push("its description");
    if (String(item.location || "").trim()) extras.push("its location");
    if (item.reminders?.useDefault || item.reminders?.overrides?.length) extras.push("its reminders");
    if (item.attachments?.length) extras.push("its attachments");
    if (item.conferenceData) extras.push("its video meeting");
    if (item.colorId && item.colorId !== "0") extras.push("its Google color");
    if (item.transparency === "transparent") extras.push("its Free status");
    if (item.visibility && item.visibility !== "default") extras.push("its visibility setting");
    if (Object.keys(item.extendedProperties?.shared || {}).length) extras.push("its shared details");
    if (Object.keys(item.extendedProperties?.private || {}).filter((key) => key !== "pomoraOperation").length) {
      extras.push("its private details");
    }
    return [...new Set(extras)];
  }

  function moveNote(item) {
    const extras = moveExtras(item);
    if (!extras.length) return "";
    const list = extras.length === 1
      ? extras[0]
      : `${extras.slice(0, -1).join(", ")} and ${extras[extras.length - 1]}`;
    return `Pomora can’t store ${list}, so ${extras.length === 1 ? "it" : "they"} will be removed with the Google event. Use Copy to Pomora to keep the original.`;
  }

  function eventLink(value) {
    try {
      const url = new URL(value);
      return url.origin === "https://calendar.google.com" || url.origin === "https://www.google.com" &&
        url.pathname.startsWith("/calendar/") ? url.href : "";
    } catch {
      return "";
    }
  }

  function init(calendar) {
    const button = document.getElementById("calGoogleConnect");
    const status = document.getElementById("calGoogleStatus");
    const refreshButton = document.getElementById("calGoogleRefresh");
    const writeButton = document.getElementById("calGoogleWrite");
    const control = document.getElementById("calCalendars");
    const toggle = document.getElementById("calCalendarsToggle");
    if (!button || !status || !refreshButton || !writeButton || !control || !toggle) return null;

    let oauth;
    let authorizing = false;
    let session;
    let accounts = [];
    let expiryTimer;
    let range;
    let request;
    let refreshTimer;
    let loadedRange = "";
    let loadedAt = 0;
    const connectionText = () => session?.write ? "Editing enabled" : "Read-only access";

    function clearStoredSession() {
      try {
        sessionStorage.removeItem(SESSION_KEY);
      } catch (error) {}
    }

    function persistSession() {
      if (!session) {
        clearStoredSession();
        return;
      }
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({
          token: session.token,
          accountId: session.accountId,
          write: Boolean(session.write),
          expiresAt: session.expiresAt,
        }));
      } catch (error) {}
    }

    function armExpiry(expiresAt) {
      clearTimeout(expiryTimer);
      const delay = expiresAt - Date.now();
      if (delay <= 0) {
        disconnect("Google Calendar access expired. Reconnect to continue.");
        return;
      }
      expiryTimer = setTimeout(
        () => disconnect("Google Calendar access expired. Reconnect to continue."),
        delay,
      );
    }

    function restoreSession() {
      let stored = null;
      try {
        stored = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
      } catch (error) {
        stored = null;
      }
      if (!stored?.token || !stored.accountId || !Number.isFinite(stored.expiresAt)) {
        clearStoredSession();
        return false;
      }
      if (stored.expiresAt <= Date.now()) {
        clearStoredSession();
        return false;
      }
      session = {
        token: stored.token,
        accountId: stored.accountId,
        write: Boolean(stored.write),
        expiresAt: stored.expiresAt,
      };
      armExpiry(stored.expiresAt);
      paintConnection();
      status.textContent = connectionText();
      return true;
    }

    function paintConnection() {
      if (!session && [refreshButton, writeButton].includes(document.activeElement)) button.focus();
      if (session?.write && document.activeElement === writeButton) refreshButton.focus();
      button.textContent = session ? "Disconnect" : "Connect";
      button.classList.toggle("is-danger", Boolean(session));
      button.classList.toggle("is-primary", !session);
      writeButton.hidden = !session || session.write;
      refreshButton.hidden = !session;
      control.dataset.connected = String(Boolean(session));
    }

    function disconnect(message = "", revoke = false) {
      const previous = session;
      session = null;
      accounts = [];
      request?.controller.abort();
      request = null;
      clearTimeout(refreshTimer);
      refreshTimer = null;
      clearTimeout(expiryTimer);
      loadedRange = "";
      clearStoredSession();
      refreshButton.removeAttribute("aria-disabled");
      paintConnection();
      if (message) button.textContent = "Reconnect";
      status.textContent = message || "Not connected";
      calendar.clearProvider("google");
      if (revoke && previous) {
        if (oauth) oauth.revoke(previous.token, () => {});
        else void loadIdentity().then((service) => service.revoke(previous.token, () => {})).catch(() => {});
      }
    }

    function rangesToLoad() {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      const today = [start.toISOString(), end.toISOString()];
      return range[0] <= today[0] && range[1] >= today[1] ? [range] : [range, today];
    }

    async function fetchEvents(entry, [start, end], active, signal) {
      const first = Date.parse(start);
      const last = Date.parse(end);
      const firstDay = PlannerCalendar.dayISO(new Date(first));
      const lastDay = PlannerCalendar.dayISO(new Date(last));
      // Google filters all-day events using each calendar's zone, which can be a day away from the viewer's.
      const zonePadding = 26 * 3_600_000;
      const items = await pages(eventsPath(entry.id), new URLSearchParams({
        timeMin: new Date(first - zonePadding).toISOString(),
        timeMax: new Date(last + zonePadding).toISOString(),
        singleEvents: "true", maxResults: 2500, maxAttendees: 1,
        fields: "nextPageToken,items(" + EVENT_FIELDS + ")",
      }), active.token, signal);
      return items.filter((item) => {
        if (item.status === "cancelled" || !item.id || !item.start) return false;
        if (item.start.date) {
          return item.start.date < lastDay &&
            (item.end?.date ? item.end.date > firstDay : item.start.date >= firstDay);
        }
        const startTime = Date.parse(item.start.dateTime);
        const endTime = item.end?.dateTime ? Date.parse(item.end.dateTime) : startTime + 1;
        return startTime < last && endTime > first;
      }).map((item) => {
        const canManage = manageable(item);
        const label = entry.summaryOverride || entry.summary || "Google Calendar";
        const schedule = scheduleOf(item);
        return {
          id: viewId(entry.id, item.id),
          title: item.summary || "Untitled event",
          date: item.start.date,
          allDay: Boolean(item.start.date),
          start: item.start.dateTime,
          end: item.end?.dateTime,
          color: entry.backgroundColor || "",
          providerRef: Object.freeze({
            provider: "google",
            accountId: active.accountId,
            calendarId: entry.id,
            eventId: item.id,
            version: item.etag,
            label,
            canManage,
            canMoveLocal: canMoveToLocal(item, schedule),
            moveNote: moveNote(item),
            url: eventLink(item.htmlLink),
            schedule: Object.freeze(schedule),
            start: Object.freeze(item.start),
            end: Object.freeze(item.end),
          }),
          google: Object.freeze({
            accountId: active.accountId, calendarId: entry.id, eventId: item.id, label,
            etag: item.etag, canManage, canMoveLocal: canMoveToLocal(item, schedule),
            moveNote: moveNote(item), url: eventLink(item.htmlLink),
            schedule: Object.freeze(schedule), start: Object.freeze(item.start), end: Object.freeze(item.end),
          }),
        };
      });
    }

    async function refresh(force = false) {
      if (!session || !range) return;
      clearTimeout(refreshTimer);
      refreshTimer = null;
      const active = session;
      const ranges = rangesToLoad();
      const key = ranges.flat().join("/");
      if (!force && (request?.key === key ||
          (key === loadedRange && Date.now() - loadedAt < CACHE_MS))) return;

      request?.controller.abort();
      const controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
      request = { controller, key };
      refreshButton.setAttribute("aria-disabled", "true");
      status.textContent = "Loading Google Calendar…";
      try {
        const list = await calendarList(active.token, signal);
        if (list.find((entry) => entry.primary)?.id !== active.accountId) {
          throw new Error("Google Calendar account could not be verified");
        }
        const visible = list.filter((entry) => entry.accessRole === "reader" || writable(entry));
        const events = new Map();
        let failures = 0;
        let firstFailure = null;
        // Bound concurrent Calendar API calls for accounts with many calendars.
        // One calendar failing must not blank the rest: settled batches keep
        // the successful calendars, and only an all-failure refresh throws
        // (preserving the last view, as before).
        for (let i = 0; i < visible.length; i += 4) {
          const jobs = visible.slice(i, i + 4).flatMap((entry) =>
            ranges.map((bounds) => fetchEvents(entry, bounds, active, signal)));
          for (const result of await Promise.allSettled(jobs)) {
            if (result.status === "fulfilled") {
              result.value.forEach((event) => events.set(event.id, event));
            } else {
              failures++;
              firstFailure ||= result.reason;
            }
          }
        }
        if (failures && events.size === 0) throw firstFailure || new Error("Google Calendar request failed");
        if (controller.signal.aborted || session !== active) return;
        accounts = list;
        loadedRange = failures ? "" : key;
        loadedAt = Date.now();
        status.textContent =
          connectionText() +
          (failures
            ? " · Some calendars couldn’t refresh"
            : ` · Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
        calendar.setProviderEvents("google", "Google Calendar", [...events.values()]);
      } catch (error) {
        if (controller.signal.aborted || session !== active) return;
        controller.abort();
        if (error.status === 401) disconnect("Google Calendar access expired. Reconnect to continue.");
        else status.textContent = connectionText() + " · Couldn’t refresh. Try again.";
      } finally {
        if (request?.controller === controller) {
          request = null;
          refreshButton.removeAttribute("aria-disabled");
        }
      }
    }

    async function authorize(write = false, expected = "", announce = () => {}) {
      if (authorizing) return;
      const previous = session;
      const accountId = expected || previous?.accountId;
      if (write && previous?.write && previous.accountId === accountId) return;
      authorizing = true;
      const action = write && previous ? writeButton : button;
      action.setAttribute("aria-disabled", "true");
      status.textContent = "Opening Google Calendar…";
      announce(status.textContent, false);
      const finish = (message) => {
        authorizing = false;
        action.removeAttribute("aria-disabled");
        status.textContent = message;
      };
      const failure = (message) => {
        finish(previous && session ? connectionText() + " · " + message : message);
        announce(message, false);
      };
      try {
        oauth = await loadIdentity();
        if (!navigator.userActivation.isActive) {
          failure("Sign-in is ready. Select the button again.");
          return;
        }
        oauth.initTokenClient({
          client_id: CLIENT_ID,
          scope: (write ? WRITE : READ) + " " + LIST,
          include_granted_scopes: write,
          ...(accountId ? { login_hint: accountId } : {}),
          async callback(response) {
            const hasList = oauth.hasGrantedAllScopes(response, LIST);
            const hasWrite = oauth.hasGrantedAllScopes(response, WRITE);
            const hasRead = oauth.hasGrantedAllScopes(response, READ);
            if (!response?.access_token || !hasList || !(hasWrite || hasRead)) {
              failure("Calendar access wasn’t granted.");
              return;
            }
            try {
              const list = await calendarList(response.access_token);
              const primary = list.find((entry) => entry.primary)?.id;
              if (!primary || (accountId && primary !== accountId)) {
                failure("Use the same Google account to continue.");
                return;
              }
              const seconds = Number(response.expires_in);
              if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("Invalid expiry");
              const grantedWrite = write && hasWrite;
              const expiresAt = Date.now() + seconds * 1000;
              accounts = list;
              session = { token: response.access_token, accountId: primary, write: grantedWrite, expiresAt };
              loadedRange = "";
              persistSession();
              armExpiry(expiresAt);
              paintConnection();
              finish(connectionText() + (write && !grantedWrite ? " · Editing permission wasn’t granted" : ""));
              announce(connectionText(), true);
              await refresh(true);
            } catch {
              failure("Couldn’t verify calendar access. Try again.");
            }
          },
          error_callback() { failure("Google sign-in didn’t complete. Try again."); },
        }).requestAccessToken();
      } catch {
        failure("Couldn’t open Google Calendar. Try again.");
      }
    }

    function syncRange(start, end) {
      if (start && end) range = [start.toISOString(), end.toISOString()];
      if (!session || !range) return;
      const key = rangesToLoad().flat().join("/");
      if (key === request?.key) return;
      clearTimeout(refreshTimer);
      if (request) {
        request.controller.abort();
        request = null;
        refreshButton.removeAttribute("aria-disabled");
      }
      if (loadedRange === key && Date.now() - loadedAt < CACHE_MS) {
        status.textContent = connectionText();
        return;
      }
      refreshTimer = setTimeout(() => refresh(), 250);
    }

    const choices = () => session?.write ? accounts.filter(writable).map((entry) => ({
      id: entry.id, label: entry.summaryOverride || entry.summary || "Google Calendar",
    })) : [];
    const defaultChoice = () => {
      if (!session?.write) return null;
      const entry = accounts.find((account) => account.primary && writable(account)) ||
        accounts.find(writable);
      return entry ? {
        id: entry.id, label: entry.summaryOverride || entry.summary || "Google Calendar",
      } : null;
    };
    const canManage = (ref) => Boolean(ref?.canManage && session?.write && session.accountId === ref.accountId &&
      accounts.some((entry) => entry.id === ref.calendarId && writable(entry)));
    const calendarAccess = (id) => accounts.some((entry) => entry.id === id && writable(entry))
      ? (session?.write ? "Can edit" : "Read-only access") : "Read-only calendar";

    async function write(ref, action) {
      const active = session;
      if (!active?.write || active.accountId !== ref.accountId) {
        throw new Error("Reconnect the same Google account with editing permission, then try again.");
      }
      if (!accounts.some((entry) => entry.id === ref.calendarId && writable(entry))) {
        throw new Error("This Google calendar is read-only. Refresh to check its permissions.");
      }
      try {
        const result = await action(active.token);
        if (session !== active) throw new Error("Google connection changed. Reconnect and verify the result.");
        loadedRange = "";
        return result;
      } catch (error) {
        if (error.status === 401) {
          if (session === active) disconnect("Google Calendar access expired. Reconnect to continue.");
          throw new Error("Google Calendar access expired. Reconnect to the same account and retry.");
        }
        if ([404, 410, 412].includes(error.status)) {
          void refresh(true);
          throw new Error("This event changed or was removed in Google. Review the refreshed event before trying again.");
        }
        if (error.status === 403 && error.reason !== "rateLimitExceeded" && error.reason !== "userRateLimitExceeded") {
          if (session === active && error.reason === "insufficientPermissions") {
            session = { ...active, write: false };
            persistSession();
            paintConnection();
          }
          void refresh(true);
          throw new Error("Google denied this change. Check the calendar’s permissions, then refresh.");
        }
        if (error.status === 400) throw new Error("Google rejected the event details. Check the dates and times.");
        if (error.status || error instanceof TypeError || error.name === "TimeoutError") {
          throw new Error("Couldn’t confirm the Google change. Retry the same draft or refresh to check what Google saved.");
        }
        throw error;
      }
    }

    function create(draft, attempt, beforeSend) {
      const body = {
        id: attempt.eventId, summary: draft.title, ...dateFields(draft),
        reminders: { useDefault: false },
        extendedProperties: { private: { pomoraOperation: attempt.eventId } },
      };
      return write(attempt, async (accessToken) => {
        const retry = Boolean(attempt.body);
        if (attempt.body && JSON.stringify(attempt.body) !== JSON.stringify(body)) {
          throw new Error("Retry with the original calendar and details. Google may already have saved the previous draft.");
        }
        const clearNewPin = beforeSend?.();
        attempt.body = body;
        let saved;
        try {
          saved = await api(eventsPath(attempt.calendarId) + "?sendUpdates=none", accessToken, { method: "POST", body });
        } catch (error) {
          if (error.status !== 409) {
            if (!retry && [400, 401, 403, 404].includes(error.status)) {
              attempt.body = null;
              clearNewPin?.();
            }
            throw error;
          }
          saved = await api(eventPath(attempt), accessToken);
        }
        const matchesDate = (stored, sent) => sent.date ? stored?.date === sent.date
          : Date.parse(stored?.dateTime) === Date.parse(sent.dateTime);
        if (saved?.id !== body.id || saved.status === "cancelled" ||
            saved.extendedProperties?.private?.pomoraOperation !== body.id ||
            saved.summary !== body.summary || !matchesDate(saved.start, body.start) || !matchesDate(saved.end, body.end)) {
          throw new Error("Google returned a copy with different details. Review it in Google Calendar before continuing.");
        }
        return "ext:google:" + viewId(attempt.calendarId, attempt.eventId);
      });
    }

    function update(ref, draft, originalTitle) {
      const body = {};
      if (draft.title !== originalTitle) body.summary = draft.title;
      if (["date", "start", "end", "endDate"].some((key) => ref.schedule[key] !== draft[key])) {
        Object.assign(body, dateFields(draft, ref));
      }
      return write(ref, (accessToken) => {
        if (!ref.canManage) throw new Error("Manage this event in Google Calendar.");
        if (!Object.keys(body).length) return;
        return api(eventPath(ref) + "?sendUpdates=none", accessToken, { method: "PATCH", etag: ref.etag, body });
      });
    }

    function remove(ref) {
      return write(ref, (accessToken) => {
        if (!ref.canManage) throw new Error("Manage this event in Google Calendar.");
        return api(eventPath(ref) + "?sendUpdates=none", accessToken, { method: "DELETE", etag: ref.etag });
      });
    }

    function moveToLocal(ref, saveCopy) {
      return write(ref, async (accessToken) => {
        const remote = await api(eventPath(ref), accessToken);
        if (remote.etag !== ref.etag || remote.status === "cancelled") {
          throw Object.assign(new Error("The Google event changed"), { status: 412 });
        }
        if (!canMoveToLocal(remote, scheduleOf(remote))) {
          throw new Error("This event can’t be moved to Pomora. Use Copy to Pomora to keep the original.");
        }
        if (session?.token !== accessToken || !canManage(ref)) {
          throw new Error("Google access changed. Reconnect and try again.");
        }
        const copy = saveCopy();
        try {
          await api(eventPath(ref) + "?sendUpdates=none", accessToken, { method: "DELETE", etag: ref.etag });
        } catch (error) {
          if (error.status === 401 && session?.token === accessToken) {
            disconnect("Google Calendar access expired. Reconnect to continue.");
          } else void refresh(true);
          throw new Error("Pomora saved the local copy. Refresh Google Calendar to check whether the original was removed.");
        }
        return copy;
      });
    }

    control.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !control.open) return;
      event.preventDefault();
      event.stopPropagation();
      control.open = false;
      toggle.focus();
    });
    document.addEventListener("click", (event) => {
      if (control.open && !control.contains(event.target)) control.open = false;
    });
    refreshButton.addEventListener("click", () => {
      if (!request && !authorizing) refresh(true);
    });
    button.addEventListener("click", () => {
      if (authorizing) return;
      if (session) disconnect("", true);
      else authorize(true);
    });
    writeButton.addEventListener("click", () => authorize(true));

    restoreSession();

    return {
      authorize, syncRange, refresh, choices, defaultChoice, canManage, calendarAccess, create, update, remove, moveToLocal,
      accountId: () => session?.accountId,
      canWrite: () => Boolean(session?.write),
    };
  }

  return { init };
})();
