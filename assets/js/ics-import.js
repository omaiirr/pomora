// Browser-local .ics import for the Planner calendar (Apple phase).
//
// Parses a deliberately small, safe subset of RFC 5545: standalone
// VEVENTs an export from Apple Calendar, Outlook or Google typically
// contains. Anything the local event model cannot represent faithfully
// (recurring series and their occurrences, invitations with attendees,
// multi-day timed blocks, unknown time zones) is skipped with a reason
// shown in the preview — never silently dropped or mangled. Files are
// read as text in the page; nothing is fetched or uploaded.
const PomoraIcsImport = (() => {
  "use strict";

  const MAX_FILE_BYTES = 5 * 1024 * 1024;
  const MAX_EVENTS = 2000;
  const WINDOWS_TIME_ZONES = {
    "Dateline Standard Time": "Etc/GMT+12",
    "UTC-11": "Etc/GMT+11",
    "Aleutian Standard Time": "America/Adak",
    "Hawaiian Standard Time": "Pacific/Honolulu",
    "Marquesas Standard Time": "Pacific/Marquesas",
    "Alaskan Standard Time": "America/Anchorage",
    "UTC-09": "Etc/GMT+9",
    "Pacific Standard Time (Mexico)": "America/Tijuana",
    "UTC-08": "Etc/GMT+8",
    "Pacific Standard Time": "America/Los_Angeles",
    "US Mountain Standard Time": "America/Phoenix",
    "Mountain Standard Time (Mexico)": "America/Chihuahua",
    "Mountain Standard Time": "America/Denver",
    "Central America Standard Time": "America/Guatemala",
    "Central Standard Time": "America/Chicago",
    "Easter Island Standard Time": "Pacific/Easter",
    "Central Standard Time (Mexico)": "America/Mexico_City",
    "Canada Central Standard Time": "America/Regina",
    "SA Pacific Standard Time": "America/Bogota",
    "Eastern Standard Time (Mexico)": "America/Cancun",
    "Eastern Standard Time": "America/New_York",
    "Haiti Standard Time": "America/Port-au-Prince",
    "Cuba Standard Time": "America/Havana",
    "US Eastern Standard Time": "America/Indianapolis",
    "Turks And Caicos Standard Time": "America/Grand_Turk",
    "Paraguay Standard Time": "America/Asuncion",
    "Atlantic Standard Time": "America/Halifax",
    "Venezuela Standard Time": "America/Caracas",
    "Central Brazilian Standard Time": "America/Cuiaba",
    "SA Western Standard Time": "America/La_Paz",
    "Pacific SA Standard Time": "America/Santiago",
    "Newfoundland Standard Time": "America/St_Johns",
    "Tocantins Standard Time": "America/Araguaina",
    "E. South America Standard Time": "America/Sao_Paulo",
    "SA Eastern Standard Time": "America/Cayenne",
    "Argentina Standard Time": "America/Argentina/Buenos_Aires",
    "Greenland Standard Time": "America/Nuuk",
    "Montevideo Standard Time": "America/Montevideo",
    "Magallanes Standard Time": "America/Punta_Arenas",
    "Saint Pierre Standard Time": "America/Miquelon",
    "Bahia Standard Time": "America/Bahia",
    "UTC-02": "Etc/GMT+2",
    "Mid-Atlantic Standard Time": "Etc/GMT+2",
    "Azores Standard Time": "Atlantic/Azores",
    "Cape Verde Standard Time": "Atlantic/Cape_Verde",
    "UTC": "Etc/UTC",
    "GMT Standard Time": "Europe/London",
    "Greenwich Standard Time": "Atlantic/Reykjavik",
    "Sao Tome Standard Time": "Africa/Sao_Tome",
    "Morocco Standard Time": "Africa/Casablanca",
    "W. Europe Standard Time": "Europe/Berlin",
    "Central Europe Standard Time": "Europe/Budapest",
    "Romance Standard Time": "Europe/Paris",
    "Central European Standard Time": "Europe/Warsaw",
    "W. Central Africa Standard Time": "Africa/Lagos",
    "Jordan Standard Time": "Asia/Amman",
    "GTB Standard Time": "Europe/Bucharest",
    "Middle East Standard Time": "Asia/Beirut",
    "Egypt Standard Time": "Africa/Cairo",
    "E. Europe Standard Time": "Europe/Chisinau",
    "Israel Standard Time": "Asia/Jerusalem",
    "Kaliningrad Standard Time": "Europe/Kaliningrad",
    "Sudan Standard Time": "Africa/Khartoum",
    "Libya Standard Time": "Africa/Tripoli",
    "Namibia Standard Time": "Africa/Windhoek",
    "Arabic Standard Time": "Asia/Baghdad",
    "Turkey Standard Time": "Europe/Istanbul",
    "Arab Standard Time": "Asia/Riyadh",
    "Belarus Standard Time": "Europe/Minsk",
    "Russian Standard Time": "Europe/Moscow",
    "E. Africa Standard Time": "Africa/Nairobi",
    "Iran Standard Time": "Asia/Tehran",
    "Arabian Standard Time": "Asia/Dubai",
    "Astrakhan Standard Time": "Europe/Astrakhan",
    "Azerbaijan Standard Time": "Asia/Baku",
    "Russia Time Zone 3": "Europe/Samara",
    "Mauritius Standard Time": "Indian/Mauritius",
    "Saratov Standard Time": "Europe/Saratov",
    "Georgian Standard Time": "Asia/Tbilisi",
    "Volgograd Standard Time": "Europe/Volgograd",
    "Caucasus Standard Time": "Asia/Yerevan",
    "Afghanistan Standard Time": "Asia/Kabul",
    "West Asia Standard Time": "Asia/Tashkent",
    "Ekaterinburg Standard Time": "Asia/Yekaterinburg",
    "Pakistan Standard Time": "Asia/Karachi",
    "Qyzylorda Standard Time": "Asia/Qyzylorda",
    "India Standard Time": "Asia/Kolkata",
    "Sri Lanka Standard Time": "Asia/Colombo",
    "Nepal Standard Time": "Asia/Kathmandu",
    "Central Asia Standard Time": "Asia/Almaty",
    "Bangladesh Standard Time": "Asia/Dhaka",
    "Omsk Standard Time": "Asia/Omsk",
    "Myanmar Standard Time": "Asia/Yangon",
    "SE Asia Standard Time": "Asia/Bangkok",
    "Altai Standard Time": "Asia/Barnaul",
    "W. Mongolia Standard Time": "Asia/Hovd",
    "North Asia Standard Time": "Asia/Krasnoyarsk",
    "N. Central Asia Standard Time": "Asia/Novosibirsk",
    "Tomsk Standard Time": "Asia/Tomsk",
    "China Standard Time": "Asia/Shanghai",
    "North Asia East Standard Time": "Asia/Irkutsk",
    "Singapore Standard Time": "Asia/Singapore",
    "W. Australia Standard Time": "Australia/Perth",
    "Taipei Standard Time": "Asia/Taipei",
    "Ulaanbaatar Standard Time": "Asia/Ulaanbaatar",
    "Aus Central W. Standard Time": "Australia/Eucla",
    "Transbaikal Standard Time": "Asia/Chita",
    "Tokyo Standard Time": "Asia/Tokyo",
    "North Korea Standard Time": "Asia/Pyongyang",
    "Korea Standard Time": "Asia/Seoul",
    "Yakutsk Standard Time": "Asia/Yakutsk",
    "Cen. Australia Standard Time": "Australia/Adelaide",
    "AUS Central Standard Time": "Australia/Darwin",
    "E. Australia Standard Time": "Australia/Brisbane",
    "AUS Eastern Standard Time": "Australia/Sydney",
    "West Pacific Standard Time": "Pacific/Port_Moresby",
    "Tasmania Standard Time": "Australia/Hobart",
    "Vladivostok Standard Time": "Asia/Vladivostok",
    "Lord Howe Standard Time": "Australia/Lord_Howe",
    "Bougainville Standard Time": "Pacific/Bougainville",
    "Russia Time Zone 10": "Asia/Srednekolymsk",
    "Magadan Standard Time": "Asia/Magadan",
    "Norfolk Standard Time": "Pacific/Norfolk",
    "Sakhalin Standard Time": "Asia/Sakhalin",
    "Central Pacific Standard Time": "Pacific/Guadalcanal",
    "Russia Time Zone 11": "Asia/Kamchatka",
    "New Zealand Standard Time": "Pacific/Auckland",
    "UTC+12": "Etc/GMT-12",
    "Fiji Standard Time": "Pacific/Fiji",
    "Chatham Islands Standard Time": "Pacific/Chatham",
    "UTC+13": "Etc/GMT-13",
    "Tonga Standard Time": "Pacific/Tongatapu",
    "Samoa Standard Time": "Pacific/Apia",
    "Line Islands Standard Time": "Pacific/Kiritimati",
  };

  const pad = (value) => String(value).padStart(2, "0");

  function sourceHash(text) {
    let hash = 5381;
    for (let i = 0; i < text.length; i++) {
      hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
    }
    return "ics-" + hash.toString(16).padStart(8, "0") + "-" + text.length.toString(36);
  }

  function unfold(text) {
    const lines = [];
    for (const line of String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n")) {
      if ((line.startsWith(" ") || line.startsWith("\t")) && lines.length) {
        lines[lines.length - 1] += line.slice(1);
      } else {
        lines.push(line);
      }
    }
    return lines;
  }

  function parseLine(line) {
    const match = /^([^;:]+)((?:;[^:]+)*):(.*)$/.exec(line);
    if (!match) return null;
    const params = {};
    for (const part of match[2].split(";").filter(Boolean)) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, "");
    }
    return { name: match[1].toUpperCase(), params, value: match[3] };
  }

  function unescapeText(value) {
    return String(value || "")
      .replace(/\\n/gi, "\n")
      .replace(/\\,/g, ",")
      .replace(/\\;/g, ";")
      .replace(/\\\\/g, "\\");
  }

  function dayParts(date, time) {
    return { date, time: time || "" };
  }

  function parseStamp(raw, params) {
    const value = String(raw || "").trim();
    const dateMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
    if (params.VALUE === "DATE" || dateMatch) {
      if (!dateMatch) return null;
      const date = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
      const noon = new Date(`${date}T12:00:00Z`);
      if (Number.isNaN(noon.getTime()) || noon.toISOString().slice(0, 10) !== date) return null;
      return { kind: "date", date, time: "" };
    }
    const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(value);
    if (!match) return null;
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    const time = `${match[4]}:${match[5]}`;
    if (match[7] === "Z") return { kind: "utc", date, time, seconds: match[6] };
    if (params.TZID) return { kind: "zoned", date, time, seconds: match[6], timeZone: params.TZID };
    return { kind: "floating", date, time, seconds: match[6] };
  }

  function timeZoneOffsetMs(timeZone, utcMs) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(utcMs));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const asUtc = Date.UTC(
      Number(values.year), Number(values.month) - 1, Number(values.day),
      Number(values.hour) % 24, Number(values.minute), Number(values.second),
    );
    return asUtc - Math.floor(utcMs / 1000) * 1000;
  }

  function zonedToLocal(stamp) {
    const windowsName = WINDOWS_TIME_ZONES[stamp.timeZone];
    const timeZone = windowsName ||
      (Intl.supportedValuesOf("timeZone").includes(stamp.timeZone) ? stamp.timeZone : null);
    if (!timeZone) return null;
    const guessUtc = Date.parse(`${stamp.date}T${stamp.time}:${stamp.seconds || "00"}Z`);
    if (Number.isNaN(guessUtc)) return null;
    let instant = guessUtc - timeZoneOffsetMs(timeZone, guessUtc);
    const refined = guessUtc - timeZoneOffsetMs(timeZone, instant);
    if (refined !== instant) instant = refined;
    const local = new Date(instant);
    return {
      date: `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`,
      time: `${pad(local.getHours())}:${pad(local.getMinutes())}`,
    };
  }

  function toLocalParts(stamp) {
    if (!stamp) return null;
    if (stamp.kind === "date" || stamp.kind === "floating") {
      return dayParts(stamp.date, stamp.time);
    }
    if (stamp.kind === "utc") {
      const local = new Date(`${stamp.date}T${stamp.time}:${stamp.seconds || "00"}Z`);
      if (Number.isNaN(local.getTime())) return null;
      return {
        date: `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`,
        time: `${pad(local.getHours())}:${pad(local.getMinutes())}`,
      };
    }
    return zonedToLocal(stamp);
  }

  function shiftDay(day, amount) {
    const date = new Date(`${day}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
  }

  function plusSixty(parts) {
    const local = new Date(`${parts.date}T${parts.time}:00`);
    if (Number.isNaN(local.getTime())) return null;
    local.setMinutes(local.getMinutes() + 60);
    return {
      date: `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`,
      time: `${pad(local.getHours())}:${pad(local.getMinutes())}`,
    };
  }

  function parse(text) {
    const sourceId = sourceHash(String(text || ""));
    const skipped = [];
    const events = [];
    if (typeof text !== "string" || !text.trim()) {
      return { events, skipped: [{ title: "", reason: "That file is empty." }], sourceId };
    }

    const blocks = [];
    let current = null;
    let inAlarm = false;
    for (const line of unfold(text)) {
      if (line === "BEGIN:VEVENT") {
        current = { props: [], alarmTrigger: "" };
        inAlarm = false;
        continue;
      }
      if (line === "END:VEVENT") {
        if (current) blocks.push(current);
        current = null;
        inAlarm = false;
        continue;
      }
      if (!current) continue;
      if (line === "BEGIN:VALARM") {
        inAlarm = true;
        continue;
      }
      if (line === "END:VALARM") {
        inAlarm = false;
        continue;
      }
      const parsed = parseLine(line);
      if (!parsed) continue;
      if (inAlarm) {
        if (parsed.name === "TRIGGER") current.alarmTrigger = parsed.value.trim();
        continue;
      }
      current.props.push(parsed);
    }

    if (!blocks.length) {
      return { events, skipped: [{ title: "", reason: "No events found in that file." }], sourceId };
    }

    let capped = false;
    blocks.forEach((block, index) => {
      const get = (name) => block.props.find((prop) => prop.name === name);
      const title = unescapeText(get("SUMMARY")?.value || "").replace(/\s+/g, " ").trim();
      const uid = String(get("UID")?.value || "").trim();
      const skip = (reason) => skipped.push({ title: title || "Untitled event", uid, reason });

      if (index >= MAX_EVENTS) {
        if (!capped) {
          capped = true;
          skipped.push({ title: "", reason: `Only the first ${MAX_EVENTS} events were considered.` });
        }
        return;
      }
      if (!title) return skip("No event name");
      if (get("RRULE") || get("RECURRENCE-ID")) return skip("Recurring events aren't imported yet");
      if (get("ATTENDEE")) return skip("Invitations aren't imported");
      if (String(get("STATUS")?.value || "").toUpperCase() === "CANCELLED") return skip("Cancelled event");

      const startStamp = get("DTSTART") ? parseStamp(get("DTSTART").value, get("DTSTART").params) : null;
      const endStamp = get("DTEND") ? parseStamp(get("DTEND").value, get("DTEND").params) : null;
      if (!startStamp) return skip("No usable start date");

      const reminder =
        block.alarmTrigger === "-P1D" ? "1day" : block.alarmTrigger === "PT0S" ? "day" : "none";

      if (startStamp.kind === "date") {
        const endDate = endStamp?.kind === "date" && endStamp.date > startStamp.date
          ? shiftDay(endStamp.date, -1)
          : startStamp.date;
        if (endDate !== startStamp.date) return skip("Multi-day events aren't imported yet");
        events.push({
          uid: uid || `${title}|${startStamp.date}|`,
          title,
          date: startStamp.date,
          start: "",
          end: "",
          endDate,
          allDay: true,
          reminder,
        });
        return;
      }

      const startLocal = toLocalParts(startStamp);
      if (!startLocal) return skip("Unsupported time zone");
      let endLocal = endStamp ? toLocalParts(endStamp) : null;
      if (endStamp && !endLocal) return skip("Unsupported time zone");
      if (!endLocal) endLocal = plusSixty(startLocal);
      if (!endLocal) return skip("No usable end time");
      if (endLocal.date !== startLocal.date) return skip("Multi-day timed events aren't imported yet");
      if (endLocal.time <= startLocal.time) return skip("The event ends before it starts");

      events.push({
        uid: uid || `${title}|${startLocal.date}|${startLocal.time}`,
        title,
        date: startLocal.date,
        start: startLocal.time,
        end: endLocal.time,
        endDate: startLocal.date,
        allDay: false,
        reminder,
      });
    });

    return { events, skipped, sourceId };
  }

  return { parse, MAX_FILE_BYTES, MAX_EVENTS };
})();
