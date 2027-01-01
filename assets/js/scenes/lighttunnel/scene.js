(() => {
  const { _hexToRgb } = ThemeScenes.__helpers;
  const SKY = "#020617";
  const BLUE = "#60a5fa";
  const RING_RADIUS = 231;
  const RING_SIZE = 512;
  const CORNERS = [
    [-0.54, -1], [0.5, -1], [1, -0.49], [1, 0.43],
    [0.51, 1], [-0.51, 1], [-1, 0.49], [-1, -0.43],
  ];

  const rgba = (color, alpha) => `rgba(${color},${alpha})`;
  const mix = (a, b, weight) => a.map((v, i) => Math.round(v + (b[i] - v) * weight));

  function makeRing(color, light) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = RING_SIZE;
    const ctx = canvas.getContext("2d");
    ctx.translate(RING_SIZE / 2, RING_SIZE / 2);
    ctx.beginPath();
    for (let i = 0; i < CORNERS.length; i++) {
      const [x, y] = CORNERS[i];
      const prev = CORNERS[(i + CORNERS.length - 1) % CORNERS.length];
      const next = CORNERS[(i + 1) % CORNERS.length];
      const entryX = (x * 0.92 + prev[0] * 0.08) * RING_RADIUS;
      const entryY = (y * 0.92 + prev[1] * 0.08) * RING_RADIUS;
      if (i === 0) ctx.moveTo(entryX, entryY);
      else ctx.lineTo(entryX, entryY);
      ctx.quadraticCurveTo(
        x * RING_RADIUS, y * RING_RADIUS,
        (x * 0.92 + next[0] * 0.08) * RING_RADIUS,
        (y * 0.92 + next[1] * 0.08) * RING_RADIUS,
      );
    }
    ctx.closePath();

    ctx.strokeStyle = rgba(color, light ? 0.09 : 0.14);
    ctx.lineWidth = 17;
    ctx.shadowColor = rgba(color, 0.66);
    ctx.shadowBlur = 13;
    ctx.stroke();
    ctx.shadowBlur = 0;

    const edge = mix(color, light ? [27, 42, 68] : [225, 240, 255], 0.62);
    const reflection = ctx.createLinearGradient(-RING_RADIUS, RING_RADIUS, RING_RADIUS, -RING_RADIUS);
    reflection.addColorStop(0, rgba(edge, 0.64));
    reflection.addColorStop(0.38, rgba(color, 0.22));
    reflection.addColorStop(0.67, rgba(color, 0.52));
    reflection.addColorStop(1, rgba(edge, 0.91));
    ctx.strokeStyle = reflection;
    ctx.lineWidth = 2.8;
    ctx.stroke();
    return canvas;
  }

  function makeBackdrop(w, h, state, background, color, light) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(w, 860);
    canvas.height = Math.min(h, 610);
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.scale(canvas.width / w, canvas.height / h);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);

    const { farX, farY, driftX, driftY, radiusX, radiusY } = state;
    const glow = ctx.createRadialGradient(farX, farY, 0, farX, farY, Math.min(w, h) * 0.73);
    const core = mix(color, light ? [91, 116, 153] : [204, 230, 255], 0.35);
    glow.addColorStop(0, rgba(core, light ? 0.31 : 0.48));
    glow.addColorStop(0.17, rgba(color, light ? 0.14 : 0.22));
    glow.addColorStop(0.59, rgba(color, light ? 0.055 : 0.075));
    glow.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < CORNERS.length; i++) {
      const [x, y] = CORNERS[i];
      const [nextX, nextY] = CORNERS[(i + 1) % CORNERS.length];
      const reach = 4;
      const endX = farX + (driftX + x * radiusX) * reach;
      const endY = farY + (driftY + y * radiusY) * reach;
      ctx.beginPath();
      ctx.moveTo(farX, farY);
      ctx.lineTo(endX, endY);
      ctx.lineTo(
        farX + (driftX + nextX * radiusX) * reach,
        farY + (driftY + nextY * radiusY) * reach,
      );
      ctx.closePath();
      ctx.fillStyle = rgba(color, (i % 3 === 0 ? 0.08 : 0.031) * (light ? 0.65 : 1));
      ctx.fill();
      ctx.strokeStyle = rgba(color, light ? 0.09 : 0.15);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(farX, farY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }
    return canvas;
  }

  function makeClockShade(background) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    const shade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    shade.addColorStop(0, rgba(background, 0.68));
    shade.addColorStop(0.63, rgba(background, 0.52));
    shade.addColorStop(1, rgba(background, 0));
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 128, 128);
    return canvas;
  }

  ThemeScenes.register("lighttunnel", {
    label: "Light Tunnel",
    defaults: { density: 12, speed: 1, color: BLUE, scale: 1 },
    presetBgColors: [SKY, "#000000", "#0a0e27", "#0f172a", "#1a0a2e", "#0d1117"],
    presetCombos: [
      { color: BLUE, bg: SKY },
      { color: "#fbbf24", bg: "#0a0e27" },
      { color: "#a78bfa", bg: "#1a0a2e" },
      { color: "#22d3ee", bg: "#0a1a2e" },
      { color: "#f87171", bg: "#1c0c10" },
      { color: "#e2e8f0", bg: "#050510" },
    ],
    options: [
      { key: "density", label: "Rings", type: "range", min: 4, max: 30, step: 1 },
      { key: "speed", label: "Speed", type: "range", min: 0.3, max: 3, step: 0.1 },
      { key: "scale", label: "Size", type: "range", min: 0.5, max: 2, step: 0.1 },
      { key: "color", label: "Color", type: "color" },
    ],

    init(state, w, h, opts) {
      const background = opts.bgColor || SKY;
      const backgroundRgb = _hexToRgb(background);
      const [r, g, b] = backgroundRgb;
      const light = 0.2126 * r + 0.7152 * g + 0.0722 * b >= 140;
      const color = _hexToRgb(opts.color || BLUE);
      const size = opts.scale ?? 1;
      const portrait = w < h;
      state.farX = w * 0.77;
      state.farY = h * (portrait ? 0.17 : 0.34);
      state.driftX = w * -0.29;
      state.driftY = h * (portrait ? 0.26 : 0.15);
      state.radiusX = w * (portrait ? 0.68 : 0.63) * size;
      state.radiusY = h * (portrait ? 0.61 : 0.69) * size;
      state.travel = 0;
      state.count = Math.max(4, Math.min(30, Math.round(opts.density ?? 12)));
      state.ring = makeRing(color, light);
      state.backdrop = makeBackdrop(w, h, state, background, color, light);
      state.shade = makeClockShade(backgroundRgb);
      state.shadeY = portrait ? Math.min(h * 0.32, 216) : h * (h < 520 ? 0.54 : 0.465);
      state.shadeWidth = w * (portrait ? 1.08 : 0.76);
      state.shadeHeight = portrait ? Math.min(h * 0.5, 370) : h * 0.68;
    },

    draw(ctx, w, h, state, opts, dt) {
      ctx.drawImage(state.backdrop, 0, 0, w, h);
      state.travel = (state.travel + dt * (opts.speed ?? 1) * 0.023) % 1;
      const padding = RING_SIZE / (2 * RING_RADIUS);

      for (let i = 0; i < state.count; i++) {
        const t = (i / state.count + state.travel) % 1;
        const depth = 0.028 * Math.exp(t * 4.55);
        const x = state.farX + depth * state.driftX;
        const y = state.farY + depth * state.driftY;
        const rx = depth * state.radiusX * padding;
        const ry = depth * state.radiusY * padding;
        // Once the viewport is inside the ring, its entire edge is offscreen.
        if (Math.max(x, w - x) < rx * 0.65 && Math.max(y, h - y) < ry * 0.65) continue;
        ctx.globalAlpha = 0.77 * Math.min(1, t * 4, (1 - t) * 8);
        ctx.drawImage(state.ring, x - rx, y - ry, rx * 2, ry * 2);
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(
        state.shade, (w - state.shadeWidth) / 2, state.shadeY - state.shadeHeight / 2,
        state.shadeWidth, state.shadeHeight,
      );
    },

    destroy(state) {
      if (state.ring) state.ring.width = 0;
      if (state.backdrop) state.backdrop.width = 0;
      if (state.shade) state.shade.width = 0;
    },
  });
})();
