(() => {
  const { _hexToRgb } = ThemeScenes.__helpers;
  const PLATE_SIZE = 224;
  const SITES = [
    { x: 0.08, y: 0.59, angle: 0.57, size: 1.08, phase: 0.39 },
    { x: 0.95, y: 0.34, angle: -0.77, size: 1.12, phase: 0.68 },
    { x: 0.79, y: 0.89, angle: -0.32, size: 0.95, phase: 0.47 },
    { x: 0.04, y: 0.19, angle: 1.74, size: 0.94, phase: 0.67 },
    { x: 0.99, y: 0.73, angle: -0.97, size: 0.92, phase: 0.28 },
    { x: 0.24, y: 1.03, angle: 0.35, size: 1.23, phase: 0.62 },
  ];

  function smooth(t) {
    const u = Math.max(0, Math.min(1, t));
    return u * u * (3 - 2 * u);
  }

  function makeNoise(seed) {
    const field = Float32Array.from({ length: 1024 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    });
    const at = (x, y) => field[(y & 31) * 32 + (x & 31)];
    return (x, y) => {
      const col = Math.floor(x);
      const row = Math.floor(y);
      const u = smooth(x - col);
      const v = smooth(y - row);
      const top = at(col, row) * (1 - u) + at(col + 1, row) * u;
      const bottom = at(col, row + 1) * (1 - u) + at(col + 1, row + 1) * u;
      return top * (1 - v) + bottom * v;
    };
  }

  function rgba(rgb, alpha = 1) {
    return `rgba(${rgb.join(",")},${alpha})`;
  }

  function mix(from, to, amount) {
    return from.map((channel, i) => Math.round(channel + (to[i] - channel) * amount));
  }

  function bell(x, y, cx, cy, rx, ry) {
    return 1 - Math.hypot((x - cx) / rx, (y - cy) / ry);
  }

  function thread(x, y, bias, direction) {
    return Math.sin(Math.hypot(x, y) * 33 - direction * Math.atan2(y, x) * 3 + bias);
  }

  // Bake curled heads and filamented stems once. Each drop then needs one textured quad.
  function bakePlate(base, tint, light, variant) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = PLATE_SIZE;
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(PLATE_SIZE, PLATE_SIZE);
    const data = image.data;
    const noise = makeNoise(9829 + 9157 * variant);
    const core = mix(tint, light ? [32, 24, 54] : [25, 37, 72], light ? 0.36 : 0.48);
    const dilute = mix(tint, light ? base : [185, 217, 239], light ? 0.38 : 0.29);
    const flip = variant === 1 ? -1 : 1;

    for (let row = 0; row < PLATE_SIZE; row++) {
      const y = row * 2 / (PLATE_SIZE - 1) - 1;
      for (let col = 0; col < PLATE_SIZE; col++) {
        const x = (col * 2 / (PLATE_SIZE - 1) - 1) * flip;
        const edge = smooth((1 - Math.max(Math.abs(x), Math.abs(y))) / 0.22);
        const large = noise(x * 3.3 + 8, y * 3.3 + 8) - 0.5;
        const billow = noise(x * 7.2 + 7, y * 9.6 + 7) - 0.5;
        const wx = x + large * 0.27 + billow * 0.11;
        const wy = y + (noise(x * 3.5 + 15, y * 3.5 + 10) - 0.5) * 0.27;
        const stemX = 0.11 - 0.19 * Math.sin((wy + 0.26) * 3.9 + variant * 0.56);
        const stem = bell(wx, wy, stemX, 0.22, 0.19 + 0.065 * Math.cos(wy * 6), 0.85);
        const leftHead = bell(wx, wy, -0.26 - variant * 0.05, -0.38, 0.57, 0.42);
        const rightHead = bell(wx, wy, 0.28, -0.26 + variant * 0.045, 0.50, 0.35);
        const neck = bell(wx, wy, -0.02, -0.15, 0.38, 0.42);
        const body = Math.max(stem, leftHead, rightHead, neck);
        const bias = large * 4.6 + billow * 2.5;
        const leftRoll = thread(wx + 0.32, wy + 0.4, bias, 1);
        const rightRoll = thread(wx - 0.34, wy + 0.27, bias, -1);
        const blend = smooth((wx + 0.16) / 0.32);
        const strands = leftRoll + (rightRoll - leftRoll) * blend;
        const fine = noise((wx + large * 0.25) * 21.2 + 11, wy * 19.3 + 11) - 0.5;
        const coverage = smooth((body + 0.33 * large + 0.30 * billow + 0.09 * fine + 0.03) / 0.53);
        const fold = smooth(0.38 + billow * 1.5 + strands * 0.28 + fine * 0.21);
        const weight = Math.min(1, Math.max(0, body * 0.6 + (1 - fold) * 0.52));
        const index = (row * PLATE_SIZE + col) * 4;
        for (let channel = 0; channel < 3; channel++) {
          data[index + channel] = dilute[channel] + (core[channel] - dilute[channel]) * weight;
        }
        data[index + 3] = 255 * edge * coverage * (0.24 + fold * 0.46) * (1 - 0.34 * smooth(wy + 0.05));
      }
    }

    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  ThemeScenes.register("inkwater", {
    label: "Ink in Water",
    defaults: { density: 6, speed: 1, color: "#38bdf8" },
    presetBgColors: ["#020617", "#000000", "#0a0a1a", "#0f172a", "#1a0a2e", "#0d1117"],
    presetCombos: [
      { color: "#38bdf8", bg: "#0a0a1a" },
      { color: "#06b6d4", bg: "#0a1a2e" },
      { color: "#f472b6", bg: "#1a0a2e" },
      { color: "#34d399", bg: "#0a1a0a" },
      { color: "#fbbf24", bg: "#1a1208" },
      { color: "#f87171", bg: "#1c0c10" },
    ],
    options: [
      { key: "density", label: "Ink Drops", type: "range", min: 2, max: 15, step: 1 },
      { key: "speed", label: "Speed", type: "range", min: 0.3, max: 3, step: 0.1 },
      { key: "color", label: "Ink Color", type: "color" },
    ],

    init(state, w, h, opts) {
      const base = _hexToRgb(opts.bgColor || "#080e1b");
      const tint = _hexToRgb(opts.color);
      const light = base[0] * 0.2126 + base[1] * 0.7152 + base[2] * 0.0722 > 144;
      const count = Math.min(15, Math.max(2, Math.round(opts.density ?? 6)));
      state.plumes = Array.from({ length: count }, (_, index) => {
        const site = SITES[index % SITES.length];
        const tier = Math.floor(index / SITES.length);
        return {
          ...site,
          plate: index % 3,
          x: site.x + (site.x < 0.5 ? 1 : -1) * tier * 0.045,
          y: site.y + (tier === 1 ? -0.13 : tier * 0.08),
          phase: (site.phase + tier * 0.32) % 1,
          size: site.size * (1 - tier * 0.18),
          angle: site.angle - tier * 0.25,
          cycle: 28 + index % 5 * 2.7,
        };
      }).sort((a, b) => a.size - b.size);
      state.plates = [0, 1, 2].map(variant => bakePlate(base, tint, light, variant));
      state.water = [
        rgba(mix(base, light ? [255, 255, 255] : tint, light ? 0.17 : 0.09)),
        rgba(base),
        rgba(mix(base, light ? tint : [3, 5, 17], light ? 0.095 : 0.32)),
      ];
      state.time = 0;
      state.opacity = Math.min(1, Math.sqrt(6 / count));
      state.gradient = null;
    },

    draw(ctx, w, h, state, opts, dt) {
      state.time += dt * (opts.speed ?? 1);
      if (!state.gradient) {
        state.gradient = ctx.createLinearGradient(0, 0, w * 0.27, h);
        state.water.forEach((color, i) => state.gradient.addColorStop(i * 0.5, color));
      }
      ctx.fillStyle = state.gradient;
      ctx.fillRect(0, 0, w, h);

      const width = Math.min(w * 0.82, h * 0.86);
      const height = Math.min(w * 1.22, h * 0.82);
      for (const plume of state.plumes) {
        const age = (plume.phase + state.time / plume.cycle) % 1;
        const alpha = smooth(age / 0.3) * smooth((1 - age) / 0.44) * state.opacity;
        const spread = 0.40 + 0.68 * smooth(age);
        const dw = width * plume.size * spread;
        const dh = height * plume.size * (0.62 + age * 0.45);
        const direction = plume.x > 0.5 ? -1 : 1;
        const x = plume.x * w + direction * age * width * 0.13;
        const y = plume.y * h - age * height * 0.12;

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(plume.angle + direction * age * 0.31);
        ctx.globalAlpha = alpha * (0.66 + plume.size * 0.22);
        ctx.drawImage(state.plates[plume.plate], -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      }
    },

    destroy(state) {
      for (const plate of state.plates || []) plate.width = plate.height = 1;
      state.plates = null;
      state.plumes = null;
      state.gradient = null;
    },
  });
})();
