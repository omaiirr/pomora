const AmbientAudio = (() => {
  "use strict";

  const PREFS_KEY = "pomoraAudioPrefs";
  const DB_NAME = "pomoraAudio";
  const DB_VERSION = 1;
  const STORE_NAME = "files";
  const RECORD_KEY = "current";

  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const FADE_OUT = 0.3;
  const FADE_SWITCH = 0.15;
  const NOISE_SECONDS = 4;
  const SEAM_SECONDS = 0.05;
  const NOISE_KINDS = ["white", "pink", "brown"];
  const DEFAULT_VOLUME = 45;

  /* The bundled loops (assets/audio/ambience, CC0 — see CREDITS.txt there).
     `seconds` is the exact content length: a decoder that honours the gapless
     tag returns this much audio, and one that does not hands back the raw frame
     count with the encoder's padding still on both ends. Comparing the two is
     how `trimGapless` knows which decoder it got. */
  const MP3_SAMPLE_RATE = 44100;
  const AMBIENCE = [
    {
      id: "library-quiet",
      name: "Quiet library",
      seconds: 164,
      url: "assets/audio/ambience/library-quiet.mp3",
    },
    {
      id: "rain-window",
      name: "Rain on window",
      seconds: 180,
      url: "assets/audio/ambience/rain-window.mp3",
    },
    {
      id: "ocean-waves",
      name: "Gentle ocean waves",
      seconds: 120,
      url: "assets/audio/ambience/ocean-waves.mp3",
    },
    {
      id: "forest-birds",
      name: "Forest birds",
      seconds: 120,
      url: "assets/audio/ambience/forest-birds.mp3",
    },
    {
      id: "woodland-stream",
      name: "Woodland stream",
      seconds: 120,
      url: "assets/audio/ambience/woodland-stream.mp3",
    },
    {
      id: "cafe-murmur",
      name: "Café murmur",
      seconds: 180,
      url: "assets/audio/ambience/cafe-murmur.mp3",
    },
    {
      id: "fire-crackle",
      name: "Fireplace",
      seconds: 180,
      url: "assets/audio/ambience/fire-crackle.mp3",
    },
  ];

  const MESSAGES = {
    tooBig: "Choose a file under 20 MB.",
    load: "That ambience didn't load — try again.",
    decode: "That file format isn't supported in this browser.",
    quota: "That audio file could not be saved. Check browser storage and try again.",
    read: "Your saved audio could not be opened. Check browser storage and try again.",
    missing: "Your audio file is missing — choose it again.",
    unsupported: "Audio isn't available in this browser.",
  };

  let prefs = {
    enabled: false,
    source: "none",
    noise: "brown",
    volume: DEFAULT_VOLUME,
    mute: false,
    fileName: null,
    fileSize: null,
    fileType: null,
    ambience: null,
  };

  /* Kept out of `prefs` on purpose: these describe the session, not a setting,
     so they are never written to storage. */
  let ctx = null;
  let master = null;
  let volumeNode = null;
  let activeSource = null;
  let playing = false;
  let unlocked = false;
  let phase = "idle";
  let failure = null;
  let hooks = {};
  let fileBuffer = null;
  let fileAvailable = false;
  const noiseCache = {};
  const ambienceCache = {};
  const ambienceLoading = {};
  /* Guards a late `decodeAudioData`/IndexedDB read from starting playback for a
     selection the user has already replaced. */
  let loadToken = 0;
  let pendingFileChanges = 0;

  function el(id) {
    return document.getElementById(id);
  }

  function clampVolume(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return DEFAULT_VOLUME;
    return Math.min(100, Math.max(0, Math.round(number)));
  }

  function readPrefs() {
    let raw = null;
    try {
      raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
    } catch (error) {
      raw = null;
    }
    if (!raw || typeof raw !== "object") return;

    prefs.enabled = Boolean(raw.enabled);
    prefs.source = ["noise", "file", "ambience"].includes(raw.source)
      ? raw.source
      : "none";
    prefs.ambience = AMBIENCE.some((item) => item.id === raw.ambience)
      ? raw.ambience
      : null;
    /* A preference naming a loop that no longer ships is a choice, not a
       source: fall back rather than fetch a 404 on the first play. */
    if (prefs.source === "ambience" && !prefs.ambience) prefs.source = "none";
    prefs.noise = NOISE_KINDS.includes(raw.noise) ? raw.noise : "brown";
    prefs.volume = clampVolume(raw.volume);
    prefs.mute = Boolean(raw.mute);
    prefs.fileName = typeof raw.fileName === "string" ? raw.fileName : null;
    prefs.fileSize = Number.isFinite(Number(raw.fileSize)) ? Number(raw.fileSize) : null;
    prefs.fileType = typeof raw.fileType === "string" ? raw.fileType : null;
  }

  function writePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (error) {
      /* Settings only: losing one costs a preference, never any work. */
    }
  }

  function announce() {
    if (typeof hooks.onChange === "function") hooks.onChange(state());
  }

  function state() {
    return {
      ...prefs,
      playing,
      phase,
      /* The number the graph actually holds, which is what A23 asserts: a
         "muted" that still puts signal on the wire is not muted. */
      gain: master ? master.gain.value : 0,
      ready: ctx !== null && ctx.state === "running",
      failure,
      fileName: prefs.fileName,
      hasFile: fileAvailable || Boolean(fileBuffer),
      ambience: prefs.ambience,
      sourceAvailable: ctx !== null,
    };
  }


  function ensureContext() {
    if (ctx) return true;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) {
      failure = MESSAGES.unsupported;
      return false;
    }
    try {
      ctx = new Ctor();
      master = ctx.createGain();
      /* A separate node carries the volume so mute can be one multiplication
         on master without ever forgetting the slider's value. */
      volumeNode = ctx.createGain();
      volumeNode.connect(master);
      master.connect(ctx.destination);
      applyLevels(0);
      return true;
    } catch (error) {
      ctx = null;
      failure = MESSAGES.unsupported;
      return false;
    }
  }

  function targetGain() {
    if (!playing || prefs.mute || !prefs.enabled) return 0;
    if (prefs.source === "none") return 0;
    return prefs.volume / 100;
  }

  /** Ramps to the current target. `immediate` is used while suspended, where a
   *  ramp would be inaudible anyway and the value must be right on resume. */
  function applyLevels(ramp = 0.05, immediate = false) {
    if (!ctx || !volumeNode) return;
    const now = ctx.currentTime;

    /* Every move is anchored on the value the parameter actually holds. An
       unanchored `linearRampToValueAtTime` starts from the param's intrinsic
       default (1) rather than from where automation left it, which makes the
       very first fade start at full volume and come *down* to the target —
       audible, and enough to make a gain assertion read 0.75 when the answer
       is 0.45. */
    const move = (param, value) => {
      param.cancelScheduledValues(now);
      if (immediate) {
        param.setValueAtTime(value, now);
        return;
      }
      param.setValueAtTime(param.value, now);
      param.linearRampToValueAtTime(value, now + ramp);
    };

    move(volumeNode.gain, prefs.mute ? 0 : prefs.volume / 100);
    move(master.gain, targetGain());
  }

  function stopActive(fadeSeconds = 0) {
    if (!activeSource) return;
    const node = activeSource;
    activeSource = null;
    const now = ctx ? ctx.currentTime : 0;
    try {
      if (fadeSeconds > 0) {
        node.gain.gain.cancelScheduledValues(now);
        node.gain.gain.setValueAtTime(node.gain.gain.value, now);
        node.gain.gain.linearRampToValueAtTime(0, now + fadeSeconds);
        node.bufferSource.stop(now + fadeSeconds + 0.02);
      } else {
        node.bufferSource.stop();
      }
    } catch (error) {
    }
  }

  function startBuffer(buffer, fadeSeconds) {
    const bufferSource = ctx.createBufferSource();
    const gain = ctx.createGain();
    bufferSource.buffer = buffer;
    bufferSource.loop = true;
    bufferSource.connect(gain);
    gain.connect(volumeNode);
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(fadeSeconds > 0 ? 0 : 1, now);
    if (fadeSeconds > 0) gain.gain.linearRampToValueAtTime(1, now + fadeSeconds);
    bufferSource.start(now);
    activeSource = { bufferSource, gain };
  }


  /** White noise is uniform; pink uses the Paul Kellet filter; brown integrates
   *  white noise with a leak so it cannot drift to DC. */
  function fillNoise(kind, data) {
    let last = 0;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;

    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      if (kind === "brown") {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.5;
      } else if (kind === "pink") {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
      } else {
        data[i] = white * 0.6;
      }
    }
  }

  /** Wraps the tail into the head with a 50 ms equal-power crossfade, so the
   *  loop point is continuous **by construction** rather than by luck. The
   *  extra `seam` samples are generated past the end, then mixed into the first
   *  `seam` samples with cos/sin weights — a linear crossfade would dip in the
   *  middle, which on noise is audible as a tick once per loop. */
  function buildNoiseBuffer(kind) {
    const sampleRate = ctx ? ctx.sampleRate : 48_000;
    const length = Math.round(NOISE_SECONDS * sampleRate);
    const seam = Math.round(SEAM_SECONDS * sampleRate);
    const raw = new Float32Array(length + seam);
    fillNoise(kind, raw);

    const loop = new Float32Array(length);
    loop.set(raw.subarray(0, length));
    for (let i = 0; i < seam; i++) {
      const angle = (i / seam) * (Math.PI / 2);
      loop[i] = raw[length + i] * Math.cos(angle) + loop[i] * Math.sin(angle);
    }

    const buffer = ctx.createBuffer(1, length, sampleRate);
    buffer.copyToChannel(loop, 0);
    return buffer;
  }

  function noiseBuffer() {
    const kind = prefs.noise;
    if (!noiseCache[kind]) noiseCache[kind] = buildNoiseBuffer(kind);
    return noiseCache[kind];
  }


  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("no-indexeddb"));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      let blocked = false;
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      request.onsuccess = () => {
        if (blocked) {
          request.result.close();
          return;
        }
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error || new Error("db-failed"));
      request.onblocked = () => {
        blocked = true;
        reject(new Error("Audio storage is blocked"));
      };
    });
  }

  async function readStoredBlob() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      db.close();
      const request = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("read-failed"));
      tx.onabort = () => reject(tx.error || new Error("read-aborted"));
    });
  }

  async function changeStoredFile(file, token) {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        const request = file ? store.put(file, RECORD_KEY) : store.delete(RECORD_KEY);
        let previous;
        let written;
        let next;
        request.onsuccess = () => {
          if (token !== loadToken) {
            tx.abort();
            return;
          }
          // Abort the file change if its localStorage metadata cannot be saved.
          try {
            previous = localStorage.getItem(PREFS_KEY);
            next = {
              ...prefs,
              fileName: file ? file.name || "audio file" : null,
              fileSize: file ? file.size : null,
              fileType: file ? file.type || "" : null,
              source: file ? "file" : prefs.source === "file" ? "none" : prefs.source,
              enabled: file ? true : prefs.enabled,
            };
            const value = JSON.stringify(next);
            localStorage.setItem(PREFS_KEY, value);
            written = value;
          } catch {
            tx.abort();
          }
        };
        tx.oncomplete = () => resolve(next);
        tx.onabort = () => {
          if (written !== undefined) {
            try {
              if (localStorage.getItem(PREFS_KEY) === written) {
                if (previous === null) localStorage.removeItem(PREFS_KEY);
                else localStorage.setItem(PREFS_KEY, previous);
              }
            } catch {}
          }
          reject(tx.error || new Error("Audio file change aborted"));
        };
      });
    } finally {
      db.close();
    }
  }

  function decodeBytes(bytes) {
    return new Promise((resolve, reject) => {
      /* Callback form: Safari's promise form is newer than its decodeAudioData
         support, and the callback works everywhere. */
      ctx.decodeAudioData(bytes, resolve, () => reject(new Error("decode")));
    });
  }

  async function decodeBlob(blob) {
    return decodeBytes(await blob.arrayBuffer());
  }

  /** Restores the stored file at load. A pref pointing at nothing is not an
   *  error state to hide — it is a missing file, said out loud. */
  async function restoreFile() {
    if (prefs.source !== "file") return;
    const token = ++loadToken;
    let blob;
    pendingFileChanges++;
    try {
      blob = await readStoredBlob();
      if (token !== loadToken) return;
      if (!blob) {
        failure = MESSAGES.missing;
        prefs.source = "none";
        prefs.fileName = null;
        prefs.fileSize = null;
        prefs.fileType = null;
        writePrefs();
        announce();
        return;
      }
      fileAvailable = true;
      prefs.fileName = blob.name || prefs.fileName || "audio file";
      prefs.fileSize = blob.size;
      prefs.fileType = blob.type;
      if (!ensureContext()) {
        announce();
        return;
      }
      const buffer = await decodeBlob(blob);
      if (token !== loadToken) return;
      fileBuffer = buffer;
      failure = null;
      sync();
      announce();
    } catch (error) {
      if (token !== loadToken) return;
      failure = blob ? MESSAGES.decode : MESSAGES.read;
      announce();
    } finally {
      pendingFileChanges--;
    }
  }


  /** Reads the encoder tag out of the first MPEG frame: the 3 bytes 21 into it
   *  carry the priming delay and the tail padding, 12 bits each. LAME and
   *  ffmpeg's own `Lavc` writer fill the same slot, so the tag is found by the
   *  Xing/Info header that always precedes it rather than by a brand string.
   *
   *  Must run **before** `decodeAudioData`: that detaches the ArrayBuffer. */
  function readGaplessTag(bytes) {
    const view = new DataView(bytes);
    const limit = Math.min(bytes.byteLength - 4, 40_960);
    let at = -1;
    for (let i = 0; i < limit; i++) {
      const word = view.getUint32(i);
      if (word === 0x58696e67 || word === 0x496e666f) {
        at = i;
        break;
      }
    }
    if (at < 0) return null;

    const flags = view.getUint32(at + 4);
    let cursor = at + 8;
    if (flags & 1) cursor += 4;
    if (flags & 2) cursor += 4;
    if (flags & 4) cursor += 100;
    if (flags & 8) cursor += 4;
    if (cursor + 24 > bytes.byteLength) return null;

    /* The slot holds a version string. Anything else means this is not a tag
       we understand, and guessing from it would trim real audio. */
    for (let i = 0; i < 4; i++) {
      const code = view.getUint8(cursor + i);
      if (code < 0x20 || code > 0x7e) return null;
    }

    const b0 = view.getUint8(cursor + 21);
    const b1 = view.getUint8(cursor + 22);
    const b2 = view.getUint8(cursor + 23);
    return { delay: (b0 << 4) | (b1 >> 4), padding: ((b1 & 0x0f) << 8) | b2 };
  }

  /** Trims MP3 encoder padding off both ends, so the loop wraps on real
   *  samples. The loops are crossfaded in the file, but an MP3 still carries up
   *  to ~26 ms of priming silence at the head plus padding at the tail: left in,
   *  that is a hole in the seam every pass, which no crossfade in the recording
   *  can cover.
   *
   *  Chromium and Safari return just the content; a decoder without gapless
   *  support returns the raw frame count instead. So this compares the buffer
   *  with the loop's declared length rather than assuming a decoder — and it
   *  works in seconds, because the browser's decode may be resampled (48 kHz
   *  from a 44.1 kHz file) and the tag's numbers are not. */
  function trimGapless(buffer, tag, seconds) {
    if (!seconds) return buffer;
    const excess = buffer.length - Math.round(seconds * buffer.sampleRate);
    if (excess <= 0) return buffer;

    const head = tag
      ? Math.min(Math.round((tag.delay / MP3_SAMPLE_RATE) * buffer.sampleRate), excess)
      : 0;
    const length = buffer.length - excess;
    const out = ctx.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel);
      out.copyToChannel(data.subarray(head, head + length), channel);
    }
    return out;
  }

  /** Fetches and decodes one loop, once. Failure is not cached: the next play
   *  tries again, which is what a dropped request deserves. */
  function loadAmbience(id) {
    const entry = AMBIENCE.find((item) => item.id === id);
    if (!entry) return Promise.reject(new Error("unknown-ambience"));
    if (ambienceCache[id]) return Promise.resolve(ambienceCache[id]);
    if (!ensureContext()) return Promise.reject(new Error("no-context"));

    if (!ambienceLoading[id]) {
      ambienceLoading[id] = fetch(entry.url, { credentials: "same-origin" })
        .then((response) => {
          if (!response.ok) throw new Error("http-" + response.status);
          return response.arrayBuffer();
        })
        .then(async (bytes) => {
          const tag = readGaplessTag(bytes);
          const decoded = await decodeBytes(bytes);
          ambienceCache[id] = trimGapless(decoded, tag, entry.seconds);
          return ambienceCache[id];
        })
        .finally(() => {
          delete ambienceLoading[id];
        });
    }
    return ambienceLoading[id];
  }

  function ambienceBuffer() {
    return prefs.ambience ? ambienceCache[prefs.ambience] || null : null;
  }

  /** The buffer the current source needs, whichever kind it is. */
  function activeBuffer() {
    if (prefs.source === "file") return fileBuffer;
    if (prefs.source === "ambience") return ambienceBuffer();
    return noiseBuffer();
  }


  function desired() {
    return prefs.enabled && prefs.source !== "none" && unlocked && !failure;
  }

  function sync() {
    if (!desired()) {
      if (playing) {
        playing = false;
        applyLevels(FADE_OUT);
        stopActive(FADE_OUT);
      }
      announce();
      return;
    }

    if (!ensureContext()) {
      announce();
      return;
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});

    if (prefs.source === "file" && !fileBuffer) {
      announce();
      return;
    }

    /* A loop that has not been fetched yet loads first, then comes back here;
       the fetch waits for the gesture that made `desired()` true, so a page
       load never pulls 2 MB nobody asked to hear. */
    if (prefs.source === "ambience" && !ambienceBuffer()) {
      const wanted = prefs.ambience;
      loadAmbience(wanted)
        .then(() => {
          if (prefs.source === "ambience" && prefs.ambience === wanted) sync();
        })
        .catch(() => {
          failure = MESSAGES.load;
          announce();
        });
      announce();
      return;
    }

    const buffer = activeBuffer();
    if (!buffer) {
      announce();
      return;
    }

    if (!playing) {
      playing = true;
      applyLevels(0, true);
      startBuffer(buffer, 0);
      applyLevels(FADE_OUT);
    } else {
      applyLevels(0.08);
    }
    announce();
  }


  function setEnabled(next) {
    prefs.enabled = Boolean(next);
    if (!prefs.enabled) failure = null;
    writePrefs();
    sync();
  }

  function setSource(next) {
    if (!["noise", "file", "ambience"].includes(next)) return;
    if (next === "file" && !fileBuffer) {
      /* Selecting the file source without a file asks for one; it does not
         silently switch to noise. */
      prefs.source = "file";
      writePrefs();
      if (fileAvailable || prefs.fileName) restoreFile();
      else failure = "Choose an audio file first.";
      announce();
      return;
    }
    failure = null;
    if (prefs.source === next) {
      writePrefs();
      sync();
      return;
    }
    prefs.source = next;
    writePrefs();
    /* The 150 ms switch: stop the old source over the fade, start the new one
       under it, so the handover has no silent gap and no click. */
    if (playing) {
      const buffer = activeBuffer();
      stopActive(FADE_SWITCH);
      applyLevels(0, true);
      if (buffer) startBuffer(buffer, FADE_SWITCH);
      applyLevels(FADE_SWITCH);
      announce();
      return;
    }
    sync();
  }

  /** Chooses a bundled loop. It ships with the site, so there is no picker, no
   *  IndexedDB record to lose and no 20 MB ceiling — just a fetch the first
   *  time and a cache after that. */
  async function setAmbience(id) {
    const entry = AMBIENCE.find((item) => item.id === id);
    if (!entry) return { ok: false };

    unlocked = true;
    prefs.ambience = id;
    prefs.source = "ambience";
    prefs.enabled = true;
    failure = null;
    writePrefs();
    if (!ensureContext()) {
      announce();
      return { ok: false };
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});

    try {
      await loadAmbience(id);
    } catch (error) {
      failure = MESSAGES.load;
      announce();
      return { ok: false };
    }
    /* Something else was chosen while this decoded: honour the newer choice. */
    if (prefs.source !== "ambience" || prefs.ambience !== id) return { ok: true };

    const buffer = ambienceBuffer();
    if (playing) {
      stopActive(FADE_SWITCH);
      applyLevels(0, true);
      startBuffer(buffer, FADE_SWITCH);
      applyLevels(FADE_SWITCH);
      announce();
      return { ok: true };
    }
    sync();
    return { ok: true };
  }

  function setNoise(next) {
    if (!NOISE_KINDS.includes(next)) return;
    prefs.noise = next;
    noiseCache[next] = noiseCache[next] || null;
    writePrefs();
    if (playing && prefs.source === "noise") {
      stopActive(FADE_SWITCH);
      applyLevels(0, true);
      startBuffer(noiseBuffer(), FADE_SWITCH);
      applyLevels(FADE_SWITCH);
      announce();
      return;
    }
    sync();
  }

  function setVolume(next) {
    prefs.volume = clampVolume(next);
    writePrefs();
    applyLevels(0.05);
    announce();
  }

  function setMute(next) {
    prefs.mute = Boolean(next);
    writePrefs();
    applyLevels(0.05);
    announce();
  }

  function toggleMute() {
    setMute(!prefs.mute);
  }

  /** The gesture. Called by Start and by the play control, and the only thing
   *  that may create the context on a fresh page. */
  function unlock() {
    unlocked = true;
    if (ensureContext() && ctx.state === "suspended") ctx.resume().catch(() => {});
    if (prefs.enabled) sync();
    else announce();
  }

  /** Play/pause as a user action: pausing keeps the phase but silences the
   *  source until the next play — it is not a change of preference. */
  function toggle() {
    unlocked = true;
    if (!ensureContext()) {
      announce();
      return;
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    if (!playing && (prefs.source === "none" || !prefs.enabled)) {
      announce();
      return;
    }
    if (playing) {
      playing = false;
      stopActive(FADE_OUT);
      applyLevels(FADE_OUT);
      announce();
      return;
    }
    /* A restored ambience selection has no buffer yet. Let sync() fetch and
       start it rather than ramping the gain up over silence. */
    const buffer = activeBuffer();
    if (!buffer) {
      sync();
      return;
    }
    playing = true;
    startBuffer(buffer, FADE_OUT);
    applyLevels(FADE_OUT);
    announce();
  }

  async function loadFile(file) {
    if (!file) return { ok: false, message: "" };
    if (file.size > MAX_FILE_BYTES) {
      failure = MESSAGES.tooBig;
      announce();
      return { ok: false, message: MESSAGES.tooBig };
    }
    if (!ensureContext()) {
      announce();
      return { ok: false, message: MESSAGES.unsupported };
    }

    const token = ++loadToken;
    pendingFileChanges++;
    try {
      const buffer = await decodeBlob(file);
      if (token !== loadToken) return { ok: false, message: "" };
      let next;
      try {
        next = await changeStoredFile(file, token);
      } catch {
        if (token !== loadToken) return { ok: false, message: "" };
        failure = MESSAGES.quota;
        announce();
        return { ok: false, message: MESSAGES.quota };
      }
      fileBuffer = buffer;
      fileAvailable = true;
      failure = null;
      prefs = next;
      unlocked = true;
      if (ctx.state === "suspended") ctx.resume().catch(() => {});

      if (playing) {
        stopActive(FADE_SWITCH);
        applyLevels(0, true);
        startBuffer(buffer, FADE_SWITCH);
        applyLevels(FADE_SWITCH);
        announce();
      } else {
        sync();
      }
      return { ok: true, message: "" };
    } catch (error) {
      const message = error && error.name === "QuotaExceededError"
        ? MESSAGES.quota
        : MESSAGES.decode;
      failure = message;
      announce();
      return { ok: false, message };
    } finally {
      pendingFileChanges--;
    }
  }

  async function clearFile() {
    const token = ++loadToken;
    pendingFileChanges++;
    try {
      const next = await changeStoredFile(null, token);
      prefs = next;
      fileBuffer = null;
      fileAvailable = false;
      failure = null;
      sync();
      return true;
    } catch {
      if (token !== loadToken) return false;
      failure = "Your audio file could not be removed. Check browser storage and try again.";
      announce();
      return false;
    } finally {
      pendingFileChanges--;
    }
  }

  /** The timer's phase. Reported for the panel's labels only since 2.7: sound
   *  is the user's, so a phase change never silences it or starts it. */
  function setPhase(next) {
    const wanted = ["focus", "short", "long"].includes(next) ? next : "idle";
    if (wanted === phase) return;
    phase = wanted;
    announce();
  }

  /** Used by the reset-settings path (§7.3): preferences go back to defaults,
   *  the stored blob does not — that is the user's file, not a setting. */
  function resetPreferences() {
    prefs.enabled = false;
    prefs.source = "none";
    prefs.ambience = null;
    prefs.noise = "brown";
    prefs.volume = DEFAULT_VOLUME;
    prefs.mute = false;
    phase = "idle";
    playing = false;
    writePrefs();
    stopActive(0);
    applyLevels(0, true);
    announce();
  }

  /** Debug surface for the seam assertion (A24): the loop is only correct if
   *  the generated buffer's crossfade holds its energy. */
  function probeNoise(kind = "white") {
    if (!ensureContext()) return null;
    const sampleRate = ctx.sampleRate;
    const seam = Math.round(SEAM_SECONDS * sampleRate);
    const buffer = buildNoiseBuffer(kind);
    const data = buffer.getChannelData(0);
    const rms = (from, count) => {
      let sum = 0;
      for (let i = from; i < from + count; i++) sum += data[i] * data[i];
      return Math.sqrt(sum / count);
    };
    const bodyStart = seam * 4;
    /* The seam is only good if the wrap is no bigger than an ordinary step in
       the same signal — a fixed threshold would just encode whatever this run
       happened to draw. */
    let bodyMaxStep = 0;
    for (let i = bodyStart + 1; i < data.length - seam * 2; i++) {
      bodyMaxStep = Math.max(bodyMaxStep, Math.abs(data[i] - data[i - 1]));
    }
    return {
      seamMs: (seam / sampleRate) * 1000,
      seamRms: rms(0, seam),
      bodyRms: rms(bodyStart, seam),
      last: data[data.length - 1],
      first: data[0],
      seamStep: Math.abs(data[data.length - 1] - data[0]),
      bodyMaxStep,
    };
  }

  /** Debug surface for the loop assertion (A32): what the file declares, what
   *  the decoder returned, and whether the wrap is a wrap or a hole. */
  function probeAmbience(id) {
    const entry = AMBIENCE.find((item) => item.id === id);
    const buffer = ambienceCache[id];
    if (!entry || !buffer) return null;
    const data = buffer.getChannelData(0);
    /* 10 ms at each end, as RMS: a peak over a shorter window says nothing
       about whether the loop opens on sound or on silence. */
    const edge = Math.max(1, Math.round(0.01 * buffer.sampleRate));
    const rms = (from) => {
      let sum = 0;
      for (let i = from; i < from + edge; i++) sum += data[i] * data[i];
      return Math.sqrt(sum / edge);
    };
    return {
      id,
      sampleRate: buffer.sampleRate,
      length: buffer.length,
      expected: Math.round(entry.seconds * buffer.sampleRate),
      headRms: rms(0),
      tailRms: rms(data.length - edge),
      step: Math.abs(data[0] - data[data.length - 1]),
    };
  }

  return {
    init(options) {
      hooks = options || {};
      readPrefs();
      announce();
      /* Nothing is created here: a context without a gesture is suspended and
         a suspended context on a fresh page is still a context the browser
         counts against the autoplay budget. */
      if (prefs.source === "file") restoreFile();
      else {
        const token = loadToken;
        readStoredBlob().then((blob) => {
          if (!blob || token !== loadToken) return;
          fileAvailable = true;
          prefs.fileName = blob.name || prefs.fileName || "audio file";
          announce();
        }).catch(() => {});
      }
      return this;
    },
    prefs() {
      return { ...prefs };
    },
    state,
    isFileChangePending: () => pendingFileChanges > 0,
    /** The bundled loops, for the panel's library. Names live here because
     *  this file is the one that has to fetch them. */
    ambience() {
      return AMBIENCE.map(({ id, name }) => ({ id, name }));
    },
    setEnabled,
    setSource,
    setAmbience,
    setNoise,
    setVolume,
    setMute,
    toggleMute,
    toggle,
    unlock,
    loadFile,
    clearFile,
    setPhase,
    resetPreferences,
    probeNoise,
    probeAmbience,
    /** Debug surface: the two gains and the number they are ramping to. */
    debugGains() {
      return {
        master: master ? master.gain.value : null,
        volumeNode: volumeNode ? volumeNode.gain.value : null,
        target: targetGain(),
        context: ctx ? ctx.state : null,
      };
    },
    MAX_FILE_BYTES,
    MESSAGES,
  };
})();

if (typeof window !== "undefined") window.AmbientAudio = AmbientAudio;
