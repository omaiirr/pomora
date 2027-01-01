(() => {
  "use strict";

  const { _hexToRgb, _mixHex } = ThemeScenes.__helpers;
  const TAU = 2 * Math.PI;
  const DEFAULT_BG = "#020617";
  const DEFAULT_TINT = "#a855f7";

  function buildCorona(tint, light) {
    const corona = document.createElement("canvas");
    corona.width = corona.height = 560;
    const ctx = corona.getContext("2d");
    ctx.translate(280, 280);
    const [r, g, b] = _hexToRgb(tint);

    const aura = ctx.createRadialGradient(0, 0, 97, 0, 0, 252);
    aura.addColorStop(0, _mixHex(tint, "#ffbd83", 0.68));
    aura.addColorStop(0.08, _mixHex(tint, "#8f4438", 0.59));
    aura.addColorStop(0.29, light ? "rgba(74,39,71,0.43)" : `rgba(${r},${g},${b},0.21)`);
    aura.addColorStop(0.65, light ? "rgba(108,55,84,0.11)" : `rgba(${r},${g},${b},0.043)`);
    aura.addColorStop(1, "transparent");
    ctx.fillStyle = aura;
    ctx.fillRect(-252, -252, 504, 504);

    const stream = ctx.createRadialGradient(0, 0, 100, 0, 0, 232);
    stream.addColorStop(0, "#fff0d7");
    stream.addColorStop(0.1, _mixHex(tint, "#ffd3a1", 0.77));
    stream.addColorStop(0.35, _mixHex(tint, light ? "#632c54" : "#d88764", 0.68));
    stream.addColorStop(1, "transparent");
    ctx.strokeStyle = stream;
    ctx.lineCap = "round";
    for (let i = 0; i < 246; i++) {
      const noise = (i * 0.61803399) % 1;
      const angle = (i + noise) * TAU / 246;
      const plume = 0.5 + 0.5 * Math.cos(angle * 2 + 1.56);
      const ripples = 0.56 + 0.44 * Math.cos(angle * 9 - 1.7) ** 2;
      const reach = 109 + (22 + 92 * plume ** 2) * noise * ripples;
      const bend = (0.08 + 0.36 * plume) * Math.sin(2 * angle + 1.56);
      ctx.globalAlpha = 0.13 + 0.31 * noise;
      ctx.lineWidth = 0.44 + 2.15 * noise ** 3;
      ctx.beginPath();
      ctx.moveTo(98 * Math.cos(angle), 98 * Math.sin(angle));
      const elbow = 104 + (reach - 100) * 0.48;
      ctx.quadraticCurveTo(
        elbow * Math.cos(angle + bend * 0.36),
        elbow * Math.sin(angle + bend * 0.36),
        reach * Math.cos(angle + bend),
        reach * Math.sin(angle + bend),
      );
      ctx.stroke();
    }

    const limb = ctx.createLinearGradient(-85, 76, 83, -75);
    limb.addColorStop(0, _mixHex(tint, "#ffe1bf", 0.59));
    limb.addColorStop(0.37, _mixHex(tint, "#e77b59", 0.5));
    limb.addColorStop(0.68, _mixHex(tint, "#ffb87f", 0.62));
    limb.addColorStop(1, "#fff6ec");
    ctx.strokeStyle = limb;
    for (const [width, alpha] of [[12, 0.14], [5, 0.36], [1.8, 0.9]]) {
      ctx.lineWidth = width;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(0, 0, 100.4, 0, TAU);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
    ctx.fillStyle = "#05050d";
    ctx.beginPath();
    ctx.arc(0, 0, 99.5, 0, TAU);
    ctx.fill();

    const x = 101 * Math.cos(-0.76);
    const y = 101 * Math.sin(-0.76);
    const bead = ctx.createRadialGradient(x, y, 0, x, y, 24);
    bead.addColorStop(0, "#fff8e8");
    bead.addColorStop(0.21, "rgba(255,206,159,0.61)");
    bead.addColorStop(1, "transparent");
    ctx.fillStyle = bead;
    ctx.fillRect(x - 24, y - 24, 48, 48);
    return corona;
  }

  ThemeScenes.register("eclipse", {
    label: "Eclipse",
    defaults: { speed: 1, color: DEFAULT_TINT },
    presetBgColors: ["#020617", "#000000", "#0a0a1a", "#0f172a", "#1a0a2e", "#0d1117"],
    presetCombos: [
      { color: "#a855f7", bg: "#020617" },
      { color: "#f472b6", bg: "#1a0a2e" },
      { color: "#fbbf24", bg: "#1a1208" },
      { color: "#7dd3fc", bg: "#0a1628" },
      { color: "#f87171", bg: "#1c0f0c" },
      { color: "#e2e8f0", bg: "#050510" },
    ],
    options: [
      { key: "speed", label: "Speed", type: "range", min: 0.2, max: 2, step: 0.1 },
      { key: "color", label: "Corona Color", type: "color" },
    ],

    init(state, w, h, opts) {
      const bg = opts.bgColor || DEFAULT_BG;
      const [r, g, b] = _hexToRgb(bg);
      const light = r * 0.299 + g * 0.587 + b * 0.114 > 145;
      const portrait = w < h;
      state.bg = bg;
      state.t = 0;
      state.x = w * (portrait ? 0.85 : 0.245);
      state.y = portrait ? Math.min(350, h * 0.78, Math.max(330, h * 0.42)) : h * 0.27;
      state.scale = Math.min(w * (portrait ? 0.00125 : 0.00148), h * 0.00104, 1.16);
      state.corona = buildCorona(opts.color || DEFAULT_TINT, light);
      state.starColor = light ? "#57476b" : "#aeb7d8";
      state.stars = new Path2D();
      for (let i = 1; i <= 62; i++) {
        const x = (i * 0.755921 % 1) * w;
        const y = (i * 0.517638 % 1) * h;
        const size = 0.51 + ((i * 7) % 13) / 14;
        state.stars.rect(x, y, size, size);
      }
    },

    draw(ctx, w, h, state, opts, dt) {
      state.t += dt * (opts.speed ?? 1);
      ctx.save();
      ctx.fillStyle = state.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = state.starColor;
      ctx.fill(state.stars);
      ctx.globalAlpha = 1;
      ctx.translate(state.x, state.y);
      ctx.rotate(state.t * 0.023);
      ctx.scale(state.scale, state.scale);
      ctx.drawImage(state.corona, -state.corona.width / 2, -state.corona.height / 2);
      ctx.restore();
    },

    destroy(state) {
      if (state.corona) state.corona.width = state.corona.height = 0;
      state.corona = state.stars = null;
    },
  });
})();
