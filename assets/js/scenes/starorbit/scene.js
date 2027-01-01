(() => {
  "use strict";

  const { _hexToRgb, _mixHex } = ThemeScenes.__helpers;
  const TAU = 2 * Math.PI;
  const DEFAULT_BG = "#020617";
  const DEFAULT_TINT = "#3b82f6";

  const PLANES = [
    [1.17, 0.31, -0.23],
    [1.03, 0.38, 0.44],
    [0.91, 0.29, -0.74],
    [0.79, 0.25, -0.19],
    [0.65, 0.23, 0.57],
  ];

  ThemeScenes.register("starorbit", {
    label: "Star Orbit",
    defaults: { density: 200, speed: 0.5, color: DEFAULT_TINT },
    presetBgColors: ["#020617", "#000000", "#0a0e27", "#0f172a", "#1a0a2e", "#0d1117"],
    presetCombos: [
      { color: "#3b82f6", bg: "#020617" },
      { color: "#a78bfa", bg: "#0a0015" },
      { color: "#fbbf24", bg: "#0a0e27" },
      { color: "#f472b6", bg: "#1a0a2e" },
      { color: "#4ade80", bg: "#050d0a" },
      { color: "#f87171", bg: "#1c0c10" },
    ],
    options: [
      { key: "density", label: "Stars", type: "range", min: 50, max: 600, step: 10 },
      { key: "speed", label: "Orbit Speed", type: "range", min: 0.1, max: 2, step: 0.1 },
      { key: "color", label: "Star Color", type: "color" },
    ],

    init(state, w, h, opts) {
      const tint = opts.color || DEFAULT_TINT;
      const bg = opts.bgColor || DEFAULT_BG;
      const [r, g, b] = _hexToRgb(bg);
      const light = r * 0.299 + g * 0.587 + b * 0.114 > 145;
      const portrait = w < h;
      const span = Math.min(w * 0.207, h * 0.242, 335);
      const count = Math.max(50, Math.min(600, Number(opts.density) || 200));
      const hazeChannels = _hexToRgb(tint).join(",");

      state.t = 0;
      state.bg = bg;
      state.x = w * (portrait ? 0.75 : 0.79);
      state.y = portrait ? Math.min(388, h * 0.46) : h * 0.73;
      state.span = span;
      state.ink = _mixHex(tint, light ? "#242031" : "#afd2ff", light ? 0.58 : 0.27);
      state.core = _mixHex(tint, light ? "#1b193d" : "#eff6ff", 0.71);
      state.warm = _mixHex(tint, light ? "#69464d" : "#ffe2b7", 0.65);
      state.hazeStart = `rgba(${hazeChannels},${light ? 0.09 : 0.18})`;
      state.hazeEnd = `rgba(${hazeChannels},0)`;
      state.haze = null;

      state.stars = [new Path2D(), new Path2D()];
      for (let i = 1; i <= count; i++) {
        const x = (i * 0.61803399 % 1) * w;
        const y = (i * 0.75487767 % 1) * h;
        const quiet = x > w * 0.3 && x < w * 0.7 && y > h * 0.3 && y < h * 0.68;
        const size = 0.55 + ((i * 11) % 19) / 16;
        const layer = i % 5 === 0 && !quiet ? 1 : 0;
        state.stars[layer].rect(x, y, size, size);
      }

      state.planes = PLANES.map(([a, b, tilt]) => {
        const path = new Path2D();
        const rx = a * span;
        const ry = b * span;
        path.ellipse(0, 0, rx, ry, tilt, 0, TAU);
        return { rx, ry, tilt, path, cos: Math.cos(tilt), sin: Math.sin(tilt) };
      });
      state.points = Array.from({ length: 10 + Math.round(count / 37) }, (_, i) => ({
        plane: state.planes[i % state.planes.length],
        phase: (i * 0.61803399 % 1) * TAU,
        pace: 0.1 + ((i * 13) % 19) * 0.013,
        tail: 0.11 + ((i * 7) % 13) * 0.014,
        size: 0.68 + ((i * 17) % 19) * 0.052,
        color: i % 6 === 0 ? state.warm : state.core,
      }));
    },

    draw(ctx, w, h, state, opts, dt) {
      state.t += dt * (opts.speed ?? 0.5);
      ctx.save();
      ctx.fillStyle = state.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = state.ink;
      ctx.globalAlpha = 0.19;
      ctx.fill(state.stars[0]);
      ctx.globalAlpha = 0.43;
      ctx.fill(state.stars[1]);

      ctx.globalAlpha = 1;
      ctx.translate(state.x, state.y);
      const hazeRadius = state.span * 0.92;
      if (!state.haze) {
        state.haze = ctx.createRadialGradient(0, 0, 0, 0, 0, hazeRadius);
        state.haze.addColorStop(0, state.hazeStart);
        state.haze.addColorStop(1, state.hazeEnd);
      }
      ctx.fillStyle = state.haze;
      ctx.fillRect(-hazeRadius, -hazeRadius, hazeRadius * 2, hazeRadius * 2);

      ctx.strokeStyle = state.ink;
      ctx.lineWidth = 0.8;
      for (const [index, plane] of state.planes.entries()) {
        ctx.globalAlpha = 0.15 + (index % 3) * 0.028;
        ctx.stroke(plane.path);
      }

      ctx.lineCap = "round";
      for (const point of state.points) {
        const { rx, ry, tilt, cos, sin } = point.plane;
        const angle = point.phase + state.t * point.pace;
        const depth = 0.57 + Math.sin(angle) * 0.43;
        for (let section = 0; section < 3; section++) {
          const tail = point.tail / 3;
          ctx.globalAlpha = depth * (0.15 + section * 0.16);
          ctx.lineWidth = 0.65 + section * 0.29 * depth;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, tilt, angle - (3 - section) * tail, angle - (2 - section) * tail);
          ctx.stroke();
        }

        const px = rx * Math.cos(angle);
        const py = ry * Math.sin(angle);
        const x = px * cos - py * sin;
        const y = px * sin + py * cos;
        const size = point.size * (0.75 + 0.55 * depth);
        ctx.fillStyle = point.color;
        ctx.globalAlpha = depth * 0.16;
        ctx.beginPath();
        ctx.arc(x, y, size * 2.4, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = depth;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, TAU);
        ctx.fill();
      }

      ctx.globalAlpha = 0.7;
      ctx.fillStyle = state.core;
      ctx.beginPath();
      ctx.arc(0, 0, 2, 0, TAU);
      ctx.fill();
      ctx.restore();
    },

    destroy(state) {
      state.stars = state.planes = state.points = state.haze = null;
    },
  });
})();
