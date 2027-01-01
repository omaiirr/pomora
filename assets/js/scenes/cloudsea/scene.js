(() => {
  const { _hexToRgb } = ThemeScenes.__helpers;
  const SKY = "#0f172a";
  const CLOUD = "#38bdf8";
  const BANKS = [
    { offset: 0, width: 1.3, drift: 3, opacity: 0.6 },
    { offset: 0.15, width: 1.5, drift: 6, opacity: 0.84 },
    { offset: 0.36, width: 1.8, drift: 11, opacity: 0.96 },
  ];

  const clamp = (v) => Math.max(0, Math.min(1, v));
  const smooth = (v) => v * v * (3 - 2 * v);
  const mix = (a, b, t) => a.map((value, i) => Math.round(value + (b[i] - value) * t));

  function hash(x, y, seed) {
    let value = Math.imul(x + seed * 17, 0x1b873593) ^ Math.imul(y + 73, 0x85ebca6b);
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
  }

  function noise(x, y, period, seed) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const left = ix % period, right = (ix + 1) % period;
    const u = smooth(x - ix), v = smooth(y - iy);
    const a = hash(left, iy, seed) * (1 - u) + hash(right, iy, seed) * u;
    const b = hash(left, iy + 1, seed) * (1 - u) + hash(right, iy + 1, seed) * u;
    return a * (1 - v) + b * v;
  }

  function makeBank(density, shade, rim, seed) {
    const canvas = document.createElement("canvas");
    canvas.width = 384;
    canvas.height = 112;
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(canvas.width, canvas.height);
    const fine = density * 2;
    const grain = density * 9;

    // Each noise octave wraps at the same horizontal seam.
    for (let x = 0; x < canvas.width; x++) {
      const u = x / canvas.width;
      const crest = 0.20 + 0.27 * noise(u * density, 0.3, density, seed)
        + 0.075 * noise(u * fine, 0.6, fine, seed + 1);
      for (let y = 0; y < canvas.height; y++) {
        const v = y / (canvas.height - 1);
        const billow = noise(u * fine, v * 5.5, fine, seed + 2);
        const detail = noise(u * grain, v * 13, grain, seed + 3);
        const edge = v - crest + (billow - 0.5) * 0.16 + (detail - 0.5) * 0.06;
        const alpha = smooth(clamp((edge + 0.07) / 0.21));
        const light = clamp(0.12 + 0.45 * billow + 0.16 * detail + 0.48 * (1 - clamp(edge * 3.4)));
        const i = (y * canvas.width + x) * 4;
        pixels.data[i] = shade[0] + (rim[0] - shade[0]) * light;
        pixels.data[i + 1] = shade[1] + (rim[1] - shade[1]) * light;
        pixels.data[i + 2] = shade[2] + (rim[2] - shade[2]) * light;
        pixels.data[i + 3] = alpha * 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  }

  function makeSky(w, h, background, tint, horizon, light) {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = Math.max(1, Math.min(480, Math.round(480 * h / w)));
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.scale(canvas.width, canvas.height);
    const sky = ctx.createLinearGradient(0, 0, 0, 1);
    sky.addColorStop(0, `rgb(${mix(background, light ? [255, 255, 255] : [0, 0, 0], 0.21)})`);
    sky.addColorStop(0.44, `rgb(${background})`);
    sky.addColorStop(1, `rgb(${mix(background, tint, light ? 0.11 : 0.2)})`);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1, 1);

    // Keep the dawn light close to the horizon and away from the timer.
    ctx.translate(0.77, horizon + 0.13);
    ctx.scale(0.63, 0.31);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    const morning = mix(tint, [255, 219, 192], 0.68);
    glow.addColorStop(0, `rgba(${morning},${light ? 0.24 : 0.46})`);
    glow.addColorStop(0.56, `rgba(${morning},0.10)`);
    glow.addColorStop(1, `rgba(${morning},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(-1, -1, 2, 2);
    return canvas;
  }

  ThemeScenes.register("cloudsea", {
    label: "Cloud Sea",
    defaults: { density: 8, speed: 0.5, scale: 1, color: CLOUD },
    presetBgColors: [SKY, "#020617", "#000000", "#1a1a2e", "#0a1a2e", "#0d1117"],
    presetCombos: [
      { color: CLOUD, bg: SKY },
      { color: "#fbbf24", bg: "#1a1208" },
      { color: "#f472b6", bg: "#1a0a2e" },
      { color: "#7dd3fc", bg: "#0a1a2e" },
      { color: "#e2e8f0", bg: "#020617" },
      { color: "#34d399", bg: "#0a1a0a" },
    ],
    options: [
      { key: "density", label: "Clouds", type: "range", min: 3, max: 20, step: 1 },
      { key: "speed", label: "Drift", type: "range", min: 0.1, max: 2, step: 0.1 },
      { key: "scale", label: "Cloud Size", type: "range", min: 0.5, max: 2, step: 0.1 },
      { key: "color", label: "Cloud Color", type: "color" },
    ],

    init(state, w, h, opts) {
      const background = _hexToRgb(opts.bgColor || SKY);
      const tint = _hexToRgb(opts.color || CLOUD);
      const [r, g, b] = background;
      const light = r * 0.2126 + g * 0.7152 + b * 0.0722 >= 140;
      const horizon = w < h ? 0.30 : h < 520 ? 0.64 : 0.55;
      const density = Math.max(3, Math.min(20, Math.round(opts.density ?? 8)));
      const scale = Math.max(0.5, Math.min(2, opts.scale ?? 1));
      state.sky = makeSky(w, h, background, tint, horizon, light);
      state.banks = BANKS.map((bank, i) => {
        const shade = mix(background, tint, light ? 0.12 + 0.05 * i : 0.14 + 0.09 * i);
        const rim = mix(mix(background, tint, light ? 0.38 : 0.72), [235, 246, 255], 0.31);
        const y = h * (horizon + bank.offset * (1 - horizon));
        return {
          ...bank,
          y,
          height: h - y,
          width: Math.max(w * 0.75, h * 0.62) * bank.width * scale,
          shift: 0,
          image: makeBank(Math.max(3, Math.round(density * (1.3 - i * 0.2))), shade, rim, 3 + i * 5),
        };
      });
    },

    draw(ctx, w, h, state, opts, dt) {
      ctx.drawImage(state.sky, 0, 0, w, h);
      const seconds = dt * (opts.speed ?? 0.5);
      for (const bank of state.banks) {
        bank.shift = (bank.shift + bank.drift * seconds) % bank.width;
        ctx.globalAlpha = bank.opacity;
        for (let x = -bank.shift; x < w; x += bank.width)
          ctx.drawImage(bank.image, x, bank.y, bank.width, bank.height);
      }
      ctx.globalAlpha = 1;
    },

    destroy(state) {
      if (state.sky) state.sky.width = 0;
      for (const bank of state.banks || []) bank.image.width = 0;
    },
  });
})();
