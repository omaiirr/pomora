// Outlook Calendar via Microsoft Graph, hand-rolled authorization-code
// flow with PKCE (public client, no secret). The access token lives in
// memory only; the refresh token lives in sessionStorage so the tab can
// silently restore its session, and is never written to localStorage or
// a workspace backup. Microsoft limits SPA refresh tokens to 24 hours,
// so reconnecting daily is normal here — handled like Google expiry.
// Setup (client id, redirect URIs, account types) is documented in
// lab/docs/outlook-calendar.md.
const OutlookCalendar = (() => {
  "use strict";

  const CLIENT_ID = "8912c37a-07c6-40d2-8841-7b22b9c2dbf0";
  const TENANT = "common";
  const AUTH_ROOT = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0`;
  const ROOT = "https://graph.microsoft.com/v1.0";
  const READ = "https://graph.microsoft.com/Calendars.Read";
  const WRITE = "https://graph.microsoft.com/Calendars.ReadWrite";
  const PROFILE = "https://graph.microsoft.com/User.Read";
  const CACHE_MS = 120_000;
  const PENDING_KEY = "pomoraOutlookPending";
  const REFRESH_KEY = "pomoraOutlookRefresh";
  const EVENT_FIELDS =
    "id,subject,start,end,isAllDay,type,seriesMasterId,isOrganizer,attendees,changeKey,webLink,isCancelled,isOnlineMeeting,location,bodyPreview,isReminderOn,reminderMinutesBeforeStart,transactionId";
  const writable = (entry) => entry?.canEdit === true;

  const scopesFor = (write) =>
    write
      ? ["openid", PROFILE, READ, WRITE, "offline_access"]
      : ["openid", PROFILE, READ, "offline_access"];
  const redirectUri = () => new URL("/pomora/", location.origin).href;
  const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  function randomBase64Url(byteCount) {
    const bytes = new Uint8Array(byteCount);
    crypto.getRandomValues(bytes);
    return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  }

  async function sha256Base64Url(value) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  }

  async function tokenRequest(params) {
    const response = await fetch(`${AUTH_ROOT}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(20_000),
    });
    const detail = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error("Outlook sign-in request failed");
      error.status = response.status;
      error.code = detail?.error || "";
      throw error;
    }
    return detail;
  }

  function dateParts(point) {
    const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(String(point?.dateTime || ""));
    if (!match) return { date: "", time: "" };
    return { date: match[1], time: match[2] };
  }

  function shiftDay(day, amount) {
    const date = new Date(day + "T12:00:00Z");
    date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
  }

  function scheduleOf(item) {
    const start = dateParts(item.start);
    const end = dateParts(item.end);
    if (item.isAllDay) {
      return {
        date: start.date,
        start: "",
        end: "",
        endDate: end.date ? shiftDay(end.date, -1) : start.date,
      };
    }
    return {
      date: start.date,
      start: start.time,
      end: end.time,
      endDate: end.date || start.date,
    };
  }

  function localNaive(day, time) {
    const pad = (part) => String(part).padStart(2, "0");
    const base = new Date(`${day}T${time}:00`);
    const nominal = Date.parse(`${day}T${time}Z`);
    const offsets = [-1, 0, 1].map((delta) => new Date(nominal + delta * 86_400_000).getTimezoneOffset());
    const matches = [...new Set(offsets)].filter((offset) => {
      const candidate = new Date(nominal + offset * 60_000);
      return (
        candidate.getFullYear() === Number(day.slice(0, 4)) &&
        pad(candidate.getMonth() + 1) === day.slice(5, 7) &&
        pad(candidate.getDate()) === day.slice(8, 10) &&
        `${pad(candidate.getHours())}:${pad(candidate.getMinutes())}` === time
      );
    });
    if (matches.length !== 1 || Number.isNaN(base.getTime())) {
      throw new Error("Choose an unambiguous time. This time repeats or does not exist in your time zone.");
    }
    return `${day}T${time}:00.0000000`;
  }

  function plusSixtyNaive(naive) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(naive || ""));
    if (!match) return naive;
    const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5]) + 3_600_000);
    const pad = (part) => String(part).padStart(2, "0");
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:00.0000000`;
  }

  function dateFields(draft, original) {
    const previous = original?.schedule;
    const { date, start, end } = draft;
    const endDay = draft.endDate || date;
    if (endDay < date) throw new Error("The end date has to be on or after the start date.");
    const zone = original?.start?.timeZone || browserTimeZone();
    if (!start) {
      return {
        start: { dateTime: `${date}T00:00:00.0000000`, timeZone: zone },
        end: { dateTime: `${shiftDay(endDay, 1)}T00:00:00.0000000`, timeZone: zone },
        isAllDay: true,
      };
    }
    const startUnchanged = previous?.date === date && previous.start === start;
    const startValue = startUnchanged && original?.start
      ? original.start
      : { dateTime: localNaive(date, start), timeZone: zone };
    if (!end && endDay !== date) throw new Error("Add an end time when the event ends on another day.");
    const endUnchanged = Boolean(end) && previous?.endDate === endDay && previous.end === end;
    const endValue = endUnchanged && original?.end
      ? original.end
      : {
          dateTime: end ? localNaive(endDay, end) : plusSixtyNaive(startValue.dateTime),
          timeZone: original?.end?.timeZone || zone,
        };
    if (endDay < date || (endDay === date && end && end <= start)) {
      throw new Error("The end has to be after the start.");
    }
    return { start: startValue, end: endValue, isAllDay: false };
  }

  function manageable(item) {
    return Boolean(
      item?.changeKey &&
      item.type === "singleInstance" &&
      item.isOrganizer &&
      !item.isCancelled &&
      !item.attendees?.length,
    );
  }

  function carriedReminder(item) {
    if (!item.isReminderOn) return "none";
    if (item.reminderMinutesBeforeStart === 0) return "day";
    if (item.reminderMinutesBeforeStart === 1440) return "1day";
    return "none";
  }

  function moveExtras(item) {
    const extras = [];
    if (item.isReminderOn && carriedReminder(item) === "none") {
      const minutes = Number(item.reminderMinutesBeforeStart);
      extras.push(Number.isFinite(minutes) && minutes > 0 ? `its reminder (${minutes} minutes before)` : "its reminder");
    }
    if (item.location?.displayName) extras.push("its location");
    if (String(item.bodyPreview || "").trim()) extras.push("its notes");
    if (item.isOnlineMeeting) extras.push("its online meeting");
    return extras;
  }

  function canMoveToLocal(item, schedule) {
    const subject = String(item.subject || "");
    return Boolean(
      manageable(item) &&
      item.isAllDay &&
      schedule.date === schedule.endDate &&
      subject.length > 0 &&
      subject.length <= 140 &&
      subject.replace(/\s+/g, " ").trim() === subject,
    );
  }

  function moveNote(item) {
    const extras = moveExtras(item);
    if (!extras.length) return "";
    const list = extras.length === 1
      ? extras[0]
      : `${extras.slice(0, -1).join(", ")} and ${extras[extras.length - 1]}`;
    return `Pomora can’t store ${list}, so ${extras.length === 1 ? "it" : "they"} will be removed with the Outlook event. Use Copy to Pomora to keep the original.`;
  }

  function eventLink(value) {
    try {
      const url = new URL(value);
      return ["outlook.office365.com", "outlook.live.com"].includes(url.origin.replace("https://", ""))
        ? url.href
        : "";
    } catch {
      return "";
    }
  }

  function init(calendar) {
    const button = document.getElementById("calOutlookConnect");
    const status = document.getElementById("calOutlookStatus");
    const refreshButton = document.getElementById("calOutlookRefresh");
    const writeButton = document.getElementById("calOutlookWrite");
    const control = document.getElementById("calCalendars");
    const toggle = document.getElementById("calCalendarsToggle");
    if (!button || !status || !refreshButton || !writeButton || !control || !toggle) return null;

    let authorizing = false;
    let session = null;
    let accounts = [];
    let expiryTimer;
    let range;
    let request;
    let refreshTimer;
    let loadedRange = "";
    let loadedAt = 0;
    const connectionText = () => (session?.write ? "Editing enabled" : "Read-only access");

    function paintConnection() {
      if (!session && [refreshButton, writeButton].includes(document.activeElement)) button.focus();
      if (session?.write && document.activeElement === writeButton) refreshButton.focus();
      button.textContent = session ? "Disconnect" : "Connect";
      button.classList.toggle("is-danger", Boolean(session));
      button.classList.toggle("is-primary", !session);
      writeButton.hidden = !session || session.write;
      refreshButton.hidden = !session;
      control.dataset.connected = String(Boolean(session));
      control.dataset.outlookConnected = String(Boolean(session));
    }

    async function api(path, { method = "GET", body, etag, signal, token, retry = true } = {}) {
      const url = path.startsWith("http") ? path : ROOT + path;
      const headers = { Authorization: "Bearer " + (token || session?.token || "") };
      if (body) headers["Content-Type"] = "application/json";
      if (etag) headers["If-Match"] = etag;
      if (method === "GET") headers.Prefer = `outlook.timezone="${browserTimeZone()}"`;
      const response = await fetch(url, {
        method,
        headers,
        signal: signal || AbortSignal.timeout(20_000),
        body: body && JSON.stringify(body),
      });
      if (response.status === 401 && retry && session?.refreshToken && !token) {
        if (await refreshSessionToken()) return api(path, { method, body, etag, signal, retry: false });
      }
      const detail = response.status === 204 ? null : await response.json().catch(() => null);
      if (!response.ok) {
        const error = new Error("Outlook Calendar request failed");
        error.status = response.status;
        error.code = detail?.error?.code || "";
        throw error;
      }
      return detail;
    }

    async function pages(path, signal) {
      const items = [];
      let url = ROOT + path;
      while (url) {
        const page = await api(url, { signal });
        items.push(...(page.value || []));
        url = page["@odata.nextLink"] || null;
      }
      return items;
    }

    function storeRefresh() {
      try {
        if (session?.refreshToken) {
          sessionStorage.setItem(
            REFRESH_KEY,
            JSON.stringify({
              refreshToken: session.refreshToken,
              write: session.write,
              accountId: session.accountId,
              accountEmail: session.accountEmail,
            }),
          );
        } else {
          sessionStorage.removeItem(REFRESH_KEY);
        }
      } catch (error) {}
    }

    function scheduleExpiry(seconds) {
      clearTimeout(expiryTimer);
      const delay = Math.max(0, (Number(seconds) || 3600) * 1000);
      expiryTimer = setTimeout(() => {
        void refreshSessionToken().catch(() => {
          if (session) disconnect("Outlook Calendar access expired. Reconnect to continue.");
        });
      }, delay);
    }

    async function completeSession(tokens, requestedWrite, expectedAccountId) {
      let me;
      try {
        me = await api("/me?$select=id,mail,userPrincipalName,displayName", { token: tokens.accessToken, retry: false });
      } catch {
        return { ok: false, message: "Couldn’t verify Outlook Calendar access. Try again." };
      }
      if (!me?.id || (expectedAccountId && me.id !== expectedAccountId)) {
        return { ok: false, message: "Use the same Outlook account to continue." };
      }
      const grantedWrite = tokens.scope
        ? tokens.scope.includes(WRITE)
        : Boolean(requestedWrite);
      session = {
        token: tokens.accessToken,
        refreshToken: tokens.refreshToken || session?.refreshToken || "",
        accountId: me.id,
        accountEmail: me.mail || me.userPrincipalName || "",
        write: grantedWrite,
      };
      storeRefresh();
      scheduleExpiry(tokens.expiresIn);
      accounts = [];
      loadedRange = "";
      paintConnection();
      return { ok: true };
    }

    async function refreshSessionToken() {
      let stored = null;
      try {
        stored = JSON.parse(sessionStorage.getItem(REFRESH_KEY) || "null");
      } catch {
        stored = null;
      }
      const refreshToken = session?.refreshToken || stored?.refreshToken;
      if (!refreshToken) return false;
      const wantWrite = session ? session.write : Boolean(stored?.write);
      let tokens;
      try {
        const response = await tokenRequest({
          client_id: CLIENT_ID,
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          scope: scopesFor(wantWrite).join(" "),
        });
        tokens = {
          accessToken: response.access_token,
          refreshToken: response.refresh_token || refreshToken,
          expiresIn: response.expires_in,
          scope: response.scope || "",
        };
      } catch {
        try {
          sessionStorage.removeItem(REFRESH_KEY);
        } catch (error) {}
        return false;
      }
      if (session) {
        const done = await completeSession(tokens, wantWrite, session.accountId);
        return done.ok;
      }
      return (await completeSession(tokens, wantWrite, stored?.accountId || "")).ok;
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
      try {
        sessionStorage.removeItem(REFRESH_KEY);
      } catch (error) {}
      refreshButton.removeAttribute("aria-disabled");
      paintConnection();
      if (message) button.textContent = "Reconnect";
      status.textContent = message || "Not connected";
      calendar.clearProvider("outlook");
      if (revoke && previous?.refreshToken) {
        fetch(`${AUTH_ROOT}/revoke`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token: previous.refreshToken, client_id: CLIENT_ID }),
        }).catch(() => {});
      }
    }

    const encoded = (value) => encodeURIComponent(value);
    const eventsPath = (calendarId) => `/me/calendars/${encoded(calendarId)}/events`;
    const eventPath = (ref) => `${eventsPath(ref.calendarId)}/${encoded(ref.eventId)}`;
    const viewId = (calendarId, eventId) => `${encoded(calendarId)}/${encoded(eventId)}`;

    function rangesToLoad() {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      const today = [start.toISOString(), end.toISOString()];
      return range[0] <= today[0] && range[1] >= today[1] ? [range] : [range, today];
    }

    async function calendarList(signal) {
      return pages(
        "/me/calendars?$select=id,name,color,canEdit,canViewPrivateItems,isDefaultCalendar&$top=100",
        signal,
      );
    }

    async function fetchEvents(entry, [start, end], signal) {
      const params = new URLSearchParams({
        startDateTime: start,
        endDateTime: end,
        $select: EVENT_FIELDS,
        $orderby: "start/dateTime",
        $top: "250",
      });
      const items = await pages(`/me/calendars/${encoded(entry.id)}/calendarView?${params}`, signal);
      return items
        .filter((item) => item && item.id && item.start && !item.isCancelled)
        .map((item) => {
          const canManageEventFlag = manageable(item);
          const schedule = scheduleOf(item);
          const label = entry.name || "Outlook Calendar";
          return {
            id: viewId(entry.id, item.id),
            title: item.subject || "Untitled event",
            date: schedule.date,
            allDay: Boolean(item.isAllDay),
            start: item.isAllDay ? "" : item.start.dateTime,
            end: item.isAllDay ? "" : item.end?.dateTime,
            color: "",
            reminder: carriedReminder(item),
            providerRef: Object.freeze({
              provider: "outlook",
              accountId: session.accountId,
              calendarId: entry.id,
              eventId: item.id,
              version: item.changeKey,
              label,
              canManage: canManageEventFlag,
              canMoveLocal: canMoveToLocal(item, schedule),
              moveNote: moveNote(item),
              url: eventLink(item.webLink),
              schedule: Object.freeze(schedule),
              start: Object.freeze(item.start),
              end: Object.freeze(item.end),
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
      status.textContent = "Loading Outlook Calendar…";
      try {
        const list = await calendarList(signal);
        if (controller.signal.aborted || session !== active) return;
        const events = new Map();
        let failures = 0;
        let firstFailure = null;
        for (let i = 0; i < list.length; i += 4) {
          const jobs = list.slice(i, i + 4).flatMap((entry) =>
            ranges.map((bounds) => fetchEvents(entry, bounds, signal)));
          for (const result of await Promise.allSettled(jobs)) {
            if (result.status === "fulfilled") {
              result.value.forEach((event) => events.set(event.id, event));
            } else {
              failures++;
              firstFailure ||= result.reason;
            }
          }
        }
        if (failures && events.size === 0) throw firstFailure || new Error("Outlook Calendar request failed");
        if (controller.signal.aborted || session !== active) return;
        accounts = list;
        loadedRange = failures ? "" : key;
        loadedAt = Date.now();
        status.textContent =
          connectionText() +
          (failures
            ? " · Some calendars couldn’t refresh"
            : ` · Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
        calendar.setProviderEvents("outlook", "Outlook Calendar", [...events.values()]);
      } catch (error) {
        if (controller.signal.aborted || session !== active) return;
        controller.abort();
        if (error.status === 401) disconnect("Outlook Calendar access expired. Reconnect to continue.");
        else status.textContent = connectionText() + " · Couldn’t refresh. Try again.";
      } finally {
        if (request?.controller === controller) {
          request = null;
          refreshButton.removeAttribute("aria-disabled");
        }
      }
    }

    function buildAuthorizeUrl(write, state, challenge) {
      const params = new URLSearchParams({
        client_id: CLIENT_ID,
        response_type: "code",
        redirect_uri: redirectUri(),
        response_mode: "query",
        scope: scopesFor(write).join(" "),
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
      });
      if (session?.accountEmail) params.set("login_hint", session.accountEmail);
      return `${AUTH_ROOT}/authorize?${params}`;
    }

    async function authorize(write = false, expected = "", announce = () => {}) {
      if (authorizing) return;
      const previous = session;
      const expectedAccountId = expected || previous?.accountId || "";
      if (write && previous?.write && previous.accountId === expectedAccountId) return;
      authorizing = true;
      const action = write && previous ? writeButton : button;
      action.setAttribute("aria-disabled", "true");
      status.textContent = "Opening Outlook…";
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
      let poll;
      const cleanup = () => {
        window.clearInterval(poll);
        window.removeEventListener("message", onMessage);
      };
      const onMessage = async (event) => {
        if (event.origin !== location.origin) return;
        const data = event.data;
        if (data?.type !== "pomora-outlook-token" && data?.type !== "pomora-outlook-error") return;
        cleanup();
        if (data.type === "pomora-outlook-error") {
          failure(data.message || "Outlook sign-in didn’t complete. Try again.");
          return;
        }
        const done = await completeSession(data.tokens, write, expectedAccountId);
        if (!done.ok) {
          failure(done.message);
          return;
        }
        finish(connectionText());
        announce(connectionText(), true);
        await refresh(true);
      };
      try {
        if (!navigator.userActivation?.isActive) {
          failure("Sign-in is ready. Select the button again.");
          return;
        }
        const verifier = randomBase64Url(32);
        const challenge = await sha256Base64Url(verifier);
        const state = randomBase64Url(16);
        try {
          sessionStorage.setItem(
            PENDING_KEY,
            JSON.stringify({ verifier, state, write, expected: expectedAccountId }),
          );
        } catch (error) {}
        const popup = window.open(
          buildAuthorizeUrl(write, state, challenge),
          "pomora-outlook-auth",
          "popup=yes,width=520,height=680",
        );
        if (!popup) {
          failure("Outlook sign-in popup was blocked. Allow popups for this site and try again.");
          return;
        }
        window.addEventListener("message", onMessage);
        poll = window.setInterval(() => {
          if (popup.closed) {
            cleanup();
            failure("Outlook sign-in didn’t complete. Try again.");
          }
        }, 500);
      } catch {
        cleanup();
        failure("Couldn’t open Outlook Calendar. Try again.");
      }
    }

    async function handleReturn() {
      const params = new URLSearchParams(location.search);
      const code = params.get("code");
      const authError = params.get("error");
      if (!code && !authError) return null;
      let pending = null;
      try {
        pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
        sessionStorage.removeItem(PENDING_KEY);
      } catch {
        pending = null;
      }
      history.replaceState(null, "", location.pathname + location.hash);
      if (!pending || !params.get("state") || pending.state !== params.get("state")) {
        return { errorMessage: "Outlook sign-in couldn’t be verified. Try again." };
      }
      if (authError || !code) {
        return { errorMessage: "Outlook sign-in didn’t complete. Try again." };
      }
      const response = await tokenRequest({
        client_id: CLIENT_ID,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri(),
        code_verifier: pending.verifier,
        scope: scopesFor(Boolean(pending.write)).join(" "),
      });
      return {
        tokens: {
          accessToken: response.access_token,
          refreshToken: response.refresh_token,
          expiresIn: response.expires_in,
          scope: response.scope || "",
        },
        write: Boolean(pending.write),
        expected: pending.expected || "",
      };
    }

    if (new URLSearchParams(location.search).has("code") || new URLSearchParams(location.search).has("error")) {
      void handleReturn()
        .then(async (result) => {
          if (!result) return;
          if (window.opener && window.opener !== window) {
            window.opener.postMessage(
              result.errorMessage
                ? { type: "pomora-outlook-error", message: result.errorMessage }
                : { type: "pomora-outlook-token", tokens: result.tokens, write: result.write },
              location.origin,
            );
            window.close();
            return;
          }
          if (result.errorMessage) {
            status.textContent = result.errorMessage;
            return;
          }
          const done = await completeSession(result.tokens, result.write, result.expected);
          if (!done.ok) {
            status.textContent = done.message;
            return;
          }
          await refresh(true);
        })
        .catch(() => {
          status.textContent = "Outlook sign-in couldn’t be verified. Try again.";
        });
    } else {
      let stored = null;
      try {
        stored = JSON.parse(sessionStorage.getItem(REFRESH_KEY) || "null");
      } catch {
        stored = null;
      }
      if (stored?.refreshToken) {
        void refreshSessionToken()
          .then((ok) => {
            if (ok) void refresh(true);
          })
          .catch(() => {});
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
      id: entry.id, label: entry.name || "Outlook Calendar",
    })) : [];
    const defaultChoice = () => {
      if (!session?.write) return null;
      const entry = accounts.find((account) => account.isDefaultCalendar && writable(account)) ||
        accounts.find(writable);
      return entry ? { id: entry.id, label: entry.name || "Outlook Calendar" } : null;
    };
    const canManage = (ref) => Boolean(ref?.canManage && session?.write && session.accountId === ref.accountId &&
      accounts.some((entry) => entry.id === ref.calendarId && writable(entry)));
    const calendarAccess = (id) => accounts.some((entry) => entry.id === id && writable(entry))
      ? (session?.write ? "Can edit" : "Read-only access") : "Read-only calendar";

    async function write(ref, action) {
      const active = session;
      if (!active?.write || active.accountId !== ref.accountId) {
        throw new Error("Reconnect the same Outlook account with editing permission, then try again.");
      }
      if (!accounts.some((entry) => entry.id === ref.calendarId && writable(entry))) {
        throw new Error("This Outlook calendar is read-only. Refresh to check its permissions.");
      }
      try {
        const result = await action();
        if (session !== active) throw new Error("Outlook connection changed. Reconnect and verify the result.");
        loadedRange = "";
        return result;
      } catch (error) {
        if (error.status === 401) {
          if (session === active) disconnect("Outlook Calendar access expired. Reconnect to continue.");
          throw new Error("Outlook Calendar access expired. Reconnect to the same account and retry.");
        }
        if ([404, 409, 412].includes(error.status)) {
          void refresh(true);
          throw new Error("This event changed or was removed in Outlook. Review the refreshed event before trying again.");
        }
        if (error.status === 403) {
          void refresh(true);
          throw new Error("Outlook denied this change. Check the calendar’s permissions, then refresh.");
        }
        if (error.status === 400) throw new Error("Outlook rejected the event details. Check the dates and times.");
        if (error.status || error instanceof TypeError || error.name === "TimeoutError") {
          throw new Error("Couldn’t confirm the Outlook change. Retry the same draft or refresh to check what Outlook saved.");
        }
        throw error;
      }
    }

    function create(draft, attempt, beforeSend) {
      const body = {
        subject: draft.title,
        ...dateFields(draft, null),
        transactionId: attempt.eventId,
        isReminderOn: false,
      };
      return write(attempt, async () => {
        const retry = Boolean(attempt.body);
        if (attempt.body && JSON.stringify(attempt.body) !== JSON.stringify(body)) {
          throw new Error("Retry with the original calendar and details. Outlook may already have saved the previous draft.");
        }
        const clearNewPin = beforeSend?.();
        attempt.body = body;
        let saved;
        try {
          saved = await api(eventsPath(attempt.calendarId), { method: "POST", body });
        } catch (error) {
          if (!retry && [400, 401, 403, 404].includes(error.status)) {
            attempt.body = null;
            clearNewPin?.();
          }
          throw error;
        }
        const matchesDate = (stored, sent) =>
          datesEqual(stored, sent);
        if (!saved?.id || saved.transactionId !== attempt.eventId ||
            saved.subject !== body.subject || !matchesDate(saved.start, body.start) ||
            !matchesDate(saved.end, body.end)) {
          throw new Error("Outlook returned a copy with different details. Review it in Outlook before continuing.");
        }
        return "ext:outlook:" + viewId(attempt.calendarId, saved.id);
      });
    }

    function datesEqual(stored, sent) {
      if (!stored || !sent) return false;
      if (sent.isAllDay || stored.isAllDay) {
        return dateParts(stored).date === dateParts(sent).date &&
          dateParts(stored).time === dateParts(sent).time;
      }
      return Date.parse(stored.dateTime) === Date.parse(sent.dateTime) ||
        (dateParts(stored).date === dateParts(sent).date && dateParts(stored).time === dateParts(sent).time);
    }

    function update(ref, draft, originalTitle) {
      const body = {};
      if (draft.title !== originalTitle) body.subject = draft.title;
      if (["date", "start", "end", "endDate"].some((key) => ref.schedule[key] !== draft[key])) {
        Object.assign(body, dateFields(draft, ref));
      }
      return write(ref, async () => {
        if (!ref.canManage) throw new Error("Manage this event in Outlook.");
        if (!Object.keys(body).length) return;
        return api(eventPath(ref), { method: "PATCH", etag: ref.version, body });
      });
    }

    function remove(ref) {
      return write(ref, async () => {
        if (!ref.canManage) throw new Error("Manage this event in Outlook.");
        return api(eventPath(ref), { method: "DELETE", etag: ref.version });
      });
    }

    function moveToLocal(ref, saveCopy) {
      return write(ref, async () => {
        const remote = await api(eventPath(ref));
        if (remote.changeKey !== ref.version || remote.isCancelled) {
          throw Object.assign(new Error("The Outlook event changed"), { status: 412 });
        }
        const schedule = scheduleOf(remote);
        if (!canMoveToLocal(remote, schedule)) {
          throw new Error("This event can’t be moved to Pomora. Use Copy to Pomora to keep the original.");
        }
        if (session?.accountId !== ref.accountId || !canManage(ref)) {
          throw new Error("Outlook access changed. Reconnect and try again.");
        }
        const copy = saveCopy();
        try {
          await api(eventPath(ref), { method: "DELETE", etag: ref.version });
        } catch (error) {
          if (error.status === 401 && session) {
            disconnect("Outlook Calendar access expired. Reconnect to continue.");
          } else void refresh(true);
          throw new Error("Pomora saved the local copy. Refresh Outlook Calendar to check whether the original was removed.");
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

    paintConnection();

    return {
      authorize, syncRange, refresh, choices, defaultChoice, canManage, calendarAccess, create, update, remove, moveToLocal,
      accountId: () => session?.accountId,
      canWrite: () => Boolean(session?.write),
    };
  }

  return { init };
})();
