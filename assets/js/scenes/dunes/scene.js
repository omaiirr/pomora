(() => {
  const { _hexToRgb } = ThemeScenes.__helpers;
  const RIDGES = [
    { crest: [0.62, 0.64, 0.68, 0.70, 0.67, 0.65, 0.66], lip: 0.29, fall: 0.055 },
    { crest: [0.74, 0.70, 0.71, 0.76, 0.77, 0.72, 0.69], lip: 0.27, fall: 0.087 },
    { crest: [0.80, 0.78, 0.80, 0.83, 0.81, 0.75, 0.74], lip: 0.78, fall: 0.13 },
    { crest: [0.84, 0.82, 0.87, 0.91, 0.91, 0.89, 0.88], lip: 0.30, fall: 0.16 },
    { crest: [0.98, 0.96, 0.94, 0.93, 0.92, 0.85, 0.82], lip: 0.82, fall: 0.22 },
  ];

  function mix(from, to, amount) {
    return from.map((channel, i) => Math.round(channel + (to[i] - channel) * amount));
  }

  function rgba(rgb, alpha = 1) {
    return `rgba(${rgb.join(",")},${alpha})`;
  }

  function crestAt(ridge, x) {
    const p = Math.max(0, Math.min(x, 1)) * (ridge.length - 1);
    const i = Math.min(Math.floor(p), ridge.length - 2);
    const u = p - i;
    const a = ridge[i];
    const b = ridge[i + 1];
    const slopeA = (b - ridge[Math.max(0, i - 1)]) * 0.5;
    const slopeB = (ridge[Math.min(ridge.length - 1, i + 2)] - a) * 0.5;
    return a + u * (slopeA + u * (3 * (b - a) - 2 * slopeA - slopeB +
      u * (2 * (a - b) + slopeA + slopeB)));
  }

  function trace(path, from, to, w, yAt) {
    path.moveTo(from * w, yAt(from));
    const segments = Math.max(4, Math.ceil(Math.abs(to - from) * w / 10));
    for (let i = 1; i <= segments; i++) {
      const x = from + (to - from) * i / segments;
      path.lineTo(x * w, yAt(x));
    }
  }

  function ridgeHeight(crest, x, h, horizon) {
    const level = crestAt(crest, x);
    return horizon === null ? level * h : horizon + (level - 0.62) * h * 0.65;
  }

  function terrain(ctx, w, h, base, sand, light, horizon) {
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.74);
    sky.addColorStop(0, rgba(mix(base, light ? [255, 255, 255] : [6, 8, 21], 0.24)));
    sky.addColorStop(0.55, rgba(base));
    sky.addColorStop(1, rgba(mix(base, sand, light ? 0.09 : 0.18)));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.17, (horizon ?? h * 0.62) + h * 0.04);
    ctx.scale(w * 0.79, h * 0.25);
    const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    haze.addColorStop(0, rgba(sand, light ? 0.08 : 0.22));
    haze.addColorStop(1, rgba(sand, 0));
    ctx.fillStyle = haze;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();

    RIDGES.forEach(({ crest, lip, fall }, depth) => {
      const yAt = (x) => ridgeHeight(crest, x, h, horizon);
      const amount = 0.23 + depth * 0.115;
      const slope = mix(base, sand, light ? amount * 0.72 : amount);
      const shadow = mix(slope, light ? [81, 52, 42] : [12, 8, 19], 0.49);
      const rim = mix(slope, light ? [255, 253, 243] : [247, 206, 166], light ? 0.45 : 0.14);
      const shade = ctx.createLinearGradient(w * 0.09, h * 0.55, w * 0.74, h * 1.08);
      shade.addColorStop(0, rgba(rim));
      shade.addColorStop(0.50, rgba(slope));
      shade.addColorStop(1, rgba(shadow));

      const ground = new Path2D();
      trace(ground, 0, 1, w, yAt);
      ground.lineTo(w, h);
      ground.lineTo(0, h);
      ground.closePath();
      ctx.fillStyle = shade;
      ctx.fill(ground);

      const slip = new Path2D();
      const direction = depth === 2 || depth === 4 ? -1 : 1;
      const tip = lip + direction * 0.43;
      trace(slip, lip, tip, w, yAt);
      const segments = Math.max(16, Math.ceil(w / 27));
      for (let i = segments - 1; i >= 0; i--) {
        const u = i / segments;
        const x = lip + (tip - lip) * u;
        const bend = Math.pow(Math.sin(Math.PI * u), 1.25) * (1 - u * 0.55);
        slip.lineTo(x * w, yAt(x) + bend * fall * h);
      }
      slip.closePath();
      const slipShade = ctx.createLinearGradient(lip * w, yAt(lip), tip * w, yAt(tip) + fall * h);
      slipShade.addColorStop(0, rgba(shadow, 0.9));
      slipShade.addColorStop(0.68, rgba(shadow, 0.47));
      slipShade.addColorStop(1, rgba(shadow, 0));
      ctx.fillStyle = slipShade;
      ctx.fill(slip);

      const edge = new Path2D();
      trace(edge, 0, 1, w, yAt);
      const sheen = ctx.createLinearGradient(0, 0, w, 0);
      sheen.addColorStop(0, rgba(rim, 0));
      sheen.addColorStop(lip, rgba(rim, 0.7));
      sheen.addColorStop(1, rgba(rim, 0.04));
      ctx.strokeStyle = sheen;
      ctx.lineWidth = 0.7 + depth * 0.15;
      ctx.stroke(edge);

      if (depth < 2) return;
      ctx.strokeStyle = sheen;
      for (let i = 0; i < 11; i++) {
        const line = new Path2D();
        const spacing = (0.015 + i * 0.0075) * h;
        trace(line, 0, 1, w, x => yAt(x) + spacing * (1 + 0.25 * Math.cos(x * 7 + depth)));
        ctx.globalAlpha = 0.2 - i * 0.012;
        ctx.lineWidth = 0.8;
        ctx.stroke(line);
      }
      ctx.globalAlpha = 1;
    });

    const grain = [new Path2D(), new Path2D()];
    let seed = 29417;
    const sample = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const count = Math.min(7500, Math.round(w * h / 150));
    for (let i = 0; i < count; i++) {
      const x = sample();
      const start = ridgeHeight(RIDGES[0].crest, x, h, horizon) / h;
      const y = start + (1 - start) * sample();
      grain[i % 2].rect(x * w, y * h, 0.55 + sample() * 0.9, 0.7);
    }
    ctx.fillStyle = rgba(mix(base, [255, 249, 227], 0.65), light ? 0.12 : 0.08);
    ctx.fill(grain[0]);
    ctx.fillStyle = rgba(mix(sand, [18, 15, 24], 0.7), 0.12);
    ctx.fill(grain[1]);
  }

  ThemeScenes.register("dunes", {
    label: "Sand Dunes",
    defaults: { density: 80, speed: 1, color: "#d97706" },
    presetBgColors: ["#020617", "#000000", "#1a1508", "#0f172a", "#1e1a0a", "#0d1117"],
    presetCombos: [
      { color: "#d97706", bg: "#1a1508" },
      { color: "#fbbf24", bg: "#1e1a0a" },
      { color: "#fb923c", bg: "#150f0a" },
      { color: "#f87171", bg: "#1c0c10" },
      { color: "#e2b46c", bg: "#0d1117" },
      { color: "#a78bfa", bg: "#0a0015" },
    ],
    options: [
      { key: "density", label: "Grains", type: "range", min: 20, max: 200, step: 10 },
      { key: "speed", label: "Wind", type: "range", min: 0.3, max: 3, step: 0.1 },
      { key: "color", label: "Sand Color", type: "color" },
    ],

    init(state, w, h, opts) {
      const base = _hexToRgb(opts.bgColor || "#100d17");
      const sand = _hexToRgb(opts.color);
      const light = base[0] * 0.2126 + base[1] * 0.7152 + base[2] * 0.0722 > 144;
      const scale = Math.min(1, 1600 / w, 1000 / h);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const backdrop = canvas.getContext("2d");
      backdrop.scale(canvas.width / w, canvas.height / h);
      state.horizon = w / h < 0.85 ? Math.min(h * 0.64, Math.max(300, h * 0.4)) : null;
      terrain(backdrop, w, h, base, sand, light, state.horizon);

      state.backdrop = canvas;
      state.time = 0;
      state.wind = mix(sand, light ? [104, 73, 59] : [249, 215, 169], 0.55);
      const count = Math.min(200, Math.max(20, Math.round(opts.density ?? 80)));
      state.grains = Array.from({ length: count }, (_, i) => ({
        x: Math.random(),
        phase: Math.random() * Math.PI * 2,
        rate: 11 + Math.random() * 31,
        length: 2 + Math.random() * (5 + i % 5),
        ridge: i % RIDGES.length,
        lift: 2 + Math.random() * 12,
      }));
    },

    draw(ctx, w, h, state, opts, dt) {
      ctx.drawImage(state.backdrop, 0, 0, w, h);
      state.time += dt * (opts.speed ?? 1);
      const time = state.time;
      const scale = Math.min(1.4, Math.max(0.45, h / 900));
      ctx.save();
      ctx.strokeStyle = rgba(state.wind, 0.25);
      ctx.lineWidth = 0.75 * scale;
      ctx.beginPath();
      for (const grain of state.grains) {
        const { crest } = RIDGES[grain.ridge];
        const x = (grain.x * (w + 40) + time * grain.rate * scale) % (w + 40) - 20;
        const tip = ridgeHeight(crest, x / w, h, state.horizon);
        const y = tip - (grain.lift + 2.5 * Math.sin(grain.phase + time * 1.1)) * scale;
        ctx.moveTo(x - grain.length * scale, y + scale * 0.7);
        ctx.quadraticCurveTo(x - grain.length * scale * 0.55, y - scale * 1.6, x, y);
      }
      ctx.stroke();
      ctx.restore();
    },

    destroy(state) {
      if (state.backdrop) state.backdrop.width = state.backdrop.height = 1;
      state.backdrop = null;
      state.grains = null;
    },
  });
})();
