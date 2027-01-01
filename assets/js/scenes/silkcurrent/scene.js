(() => {
  const { _hexToRgb } = ThemeScenes.__helpers;
  const BACKGROUND = "#211621";
  const SILK = "#d592aa";
  const TAU = Math.PI * 2;
  const SHEETS = [
    { edge: 0.28, reach: 0.62, sag: 0.13, phase: 0.9, shade: 0.65, drift: 1.1 },
    { edge: 0.08, reach: 0.72, sag: 0.11, phase: 2.4, shade: 1, drift: 0.9 },
    { edge: 0.19, reach: 0.72, sag: 0.10, phase: 0.2, shade: 0.92, drift: 0.75 },
  ];

  const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
  const clamp = (value) => Math.min(1, Math.max(0, value));
  const smooth = (value) => value * value * (3 - 2 * value);

  function weave(sheet, base, dye, depth, light) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(canvas.width, canvas.height);
    const shadow = mix(base, light ? [35, 23, 33] : [0, 0, 0], light ? 0.26 : 0.38);
    const lustre = mix(dye, [255, 238, 219], light ? 0.52 : 0.32);
    const cloth = mix(base, dye, light ? 0.17 : 0.28);

    // Sample the lit pleats in cloth coordinates so the shading follows the hem.
    for (let x = 0; x < canvas.width; x++) {
      const u = x / canvas.width;
      const hem = sheet.edge + sheet.reach * (1 - u) ** 2.55
        + sheet.sag * Math.sin(u * 6.8 + sheet.phase) * (0.55 + u * 0.45);
      const width = 0.9 + 0.21 * Math.sin(u * 4.8 + sheet.phase);
      const offset = 0.16 * Math.sin(u * 5.9 + sheet.phase) + 0.22 * u;
      const sideLight = (0.68 + 0.26 * Math.sin(u * 3.9 + 0.55)) * sheet.shade;
      const rows = Math.min(canvas.height, Math.ceil(hem * canvas.height + 1));
      for (let y = 0; y < rows; y++) {
        const inward = hem - y / canvas.height;
        const angle = (inward / width * 2.9 + offset) * TAU;
        const crest = Math.max(0, Math.cos(angle));
        const trough = Math.max(0, -Math.cos(angle + 0.72));
        const rim = Math.exp(-Math.abs(inward - 0.009) * 103);
        const grain = (((x * 31 ^ y * 17 ^ x * y * 13) & 31) / 31 - 0.5) * 3.6;
        const reflection = clamp((crest * crest * (0.56 - 0.22 * inward) + rim * 0.15) * sideLight * depth);
        const crease = trough * trough * 0.80 * depth;
        const pixel = (y * canvas.width + x) * 4;
        for (let channel = 0; channel < 3; channel++) {
          const shaded = cloth[channel] + (shadow[channel] - cloth[channel]) * crease;
          pixels.data[pixel + channel] = shaded + (lustre[channel] - shaded) * reflection + grain;
        }
        pixels.data[pixel + 3] = 255 * smooth(clamp((inward + 0.005) * 115));
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  }

  ThemeScenes.register("silkcurrent", {
    label: "Silk Current",
    defaults: { color: SILK, speed: 0.6, depth: 1 },
    presetBgColors: [BACKGROUND, "#142128", "#17182b", "#e8ded7"],
    presetCombos: [
      { color: SILK, bg: BACKGROUND },
      { color: "#86b6bc", bg: "#142128" },
      { color: "#a69bcb", bg: "#17182b" },
      { color: "#ae7782", bg: "#e8ded7" },
    ],
    options: [
      { key: "speed", label: "Drift", type: "range", min: 0.2, max: 1.5, step: 0.1 },
      { key: "depth", label: "Fold Depth", type: "range", min: 0.5, max: 1.2, step: 0.1 },
      { key: "color", label: "Fabric Color", type: "color" },
    ],

    init(state, w, h, opts) {
      const base = _hexToRgb(opts.bgColor || BACKGROUND);
      const dye = _hexToRgb(opts.color || SILK);
      const light = 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2] >= 140;
      const depth = Math.min(1.2, Math.max(0.5, Number.isFinite(opts.depth) ? opts.depth : 1));
      state.background = `rgb(${base})`;
      state.speed = Math.min(1.5, Math.max(0.2, Number.isFinite(opts.speed) ? opts.speed : 0.6));
      state.time = 0;
      state.portrait = w < h;
      state.sheets = SHEETS.map((sheet) => weave(sheet, base, dye, depth, light));
    },

    draw(ctx, w, h, state, _opts, dt) {
      state.time = (state.time + dt * state.speed * 0.29) % (TAU * 20);
      ctx.fillStyle = state.background;
      ctx.fillRect(0, 0, w, h);
      const span = h * (state.portrait ? 0.35 : 0.47);

      for (let i = 0; i < SHEETS.length; i++) {
        const shift = Math.sin(state.time * SHEETS[i].drift + SHEETS[i].phase);
        ctx.save();
        if (i === 2) {
          ctx.translate(w, h);
          ctx.rotate(Math.PI);
        }
        const top = -span * (0.15 + 0.04 * i);
        ctx.drawImage(state.sheets[i], w * (-0.11 + shift * 0.035), top,
          w * 1.22, span * (1 + shift * 0.055));
        ctx.restore();
      }
    },

    destroy(state) {
      for (const sheet of state.sheets || []) sheet.width = 0;
    },
  });
})();
