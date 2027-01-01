(() => {
  "use strict";

  const { _hexToRgb, _mixHex } = ThemeScenes.__helpers;
  const TAU = 2 * Math.PI;
  const TILT = -0.26;
  const DEFAULT_BG = "#020617";
  const DEFAULT_TINT = "#fbbf24";

  function buildDisk(tint, light) {
    const disk = document.createElement("canvas");
    disk.width = 580;
    disk.height = 380;
    const ctx = disk.getContext("2d");
    ctx.translate(disk.width / 2, disk.height / 2);

    const halo = ctx.createRadialGradient(0, 0, 45, 0, 0, 190);
    halo.addColorStop(0, _mixHex(tint, "#100b21", 0.87));
    halo.addColorStop(0.35, light ? "rgba(49,24,52,0.21)" : "rgba(41,16,29,0.73)");
    halo.addColorStop(1, "transparent");
    ctx.fillStyle = halo;
    ctx.fillRect(-190, -190, 380, 380);

    function paintSide(near) {
      ctx.save();
      ctx.rotate(TILT);
      const flare = ctx.createLinearGradient(-242, 0, 242, 0);
      flare.addColorStop(0, "transparent");
      flare.addColorStop(0.23, _mixHex(tint, light ? "#59324a" : "#b84639", 0.52));
      flare.addColorStop(0.4, _mixHex(tint, "#fff1d4", 0.72));
      flare.addColorStop(0.63, tint);
      flare.addColorStop(0.85, _mixHex(tint, light ? "#503458" : "#9b484d", 0.72));
      flare.addColorStop(1, "transparent");
      ctx.strokeStyle = flare;
      const from = near ? 0 : Math.PI;
      for (let band = 0; band < 37; band++) {
        const radius = 77 + band * 4.5;
        const turbulence = 0.68 + 0.32 * Math.sin(band * 2.8);
        const energy = Math.exp(-band * 0.11) * turbulence;
        ctx.globalAlpha = (0.05 + energy * 0.67) * (near ? 1 : 0.62);
        ctx.lineWidth = 2.3 + 2 * Math.sin(band * 1.49) ** 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, radius, radius * 0.295, 0, from, from + Math.PI);
        ctx.stroke();
      }
      ctx.restore();
    }

    paintSide(false);

    // The far edge bends over the silhouette before the near disk crosses it.
    const lens = ctx.createLinearGradient(-75, -58, 80, -25);
    lens.addColorStop(0, "transparent");
    lens.addColorStop(0.43, _mixHex(tint, "#fff2db", 0.64));
    lens.addColorStop(0.74, tint);
    lens.addColorStop(1, "transparent");
    ctx.strokeStyle = lens;
    for (const [width, alpha] of [[18, 0.1], [8, 0.26], [2.8, 0.83]]) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.ellipse(-2, -3, 74, 78, TILT, Math.PI * 0.98, TAU);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
    ctx.fillStyle = "#04030a";
    ctx.beginPath();
    ctx.arc(0, 0, 70, 0, TAU);
    ctx.fill();
    paintSide(true);
    return disk;
  }

  ThemeScenes.register("blackhole", {
    label: "Black Hole",
    defaults: { speed: 0.5, color: DEFAULT_TINT },
    presetBgColors: ["#020617", "#000000", "#0a0015", "#0f172a", "#1a0a2e", "#0d1117"],
    presetCombos: [
      { color: "#fbbf24", bg: "#020617" },
      { color: "#5eead4", bg: "#050d1a" },
      { color: "#22d3ee", bg: "#0a0015" },
      { color: "#f87171", bg: "#1c0c10" },
      { color: "#4ade80", bg: "#07120a" },
      { color: "#93c5fd", bg: "#0a0e27" },
    ],
    options: [
      { key: "speed", label: "Rotation", type: "range", min: 0.1, max: 2, step: 0.1 },
      { key: "color", label: "Disk Color", type: "color" },
    ],

    init(state, w, h, opts) {
      const tint = opts.color || DEFAULT_TINT;
      const bg = opts.bgColor || DEFAULT_BG;
      const [r, g, b] = _hexToRgb(bg);
      const light = r * 0.299 + g * 0.587 + b * 0.114 > 145;
      const portrait = w < h;

      state.bg = bg;
      state.t = 0;
      state.x = w * (portrait ? 0.65 : 0.78);
      state.y = portrait ? Math.min(h * 0.105, 92) : h * 0.25;
      state.scale = Math.min(w * (portrait ? 0.00119 : 0.00133), h * 0.00109, 1.3);
      state.disk = buildDisk(tint, light);
      state.starColor = light ? "#3a2c51" : "#c4cbea";
      state.spark = _mixHex(tint, light ? "#734334" : "#fff5e2", 0.52);
      state.stars = new Path2D();
      for (let i = 1; i <= 104; i++) {
        const x = (i * 0.61803399 % 1) * w;
        const y = (i * 0.75487767 % 1) * h;
        const size = 0.55 + ((i * 17) % 11) / 16;
        state.stars.rect(x, y, size, size);
      }
    },

    draw(ctx, w, h, state, opts, dt) {
      state.t += dt * (opts.speed ?? 0.5);
      ctx.save();
      ctx.fillStyle = state.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 0.29;
      ctx.fillStyle = state.starColor;
      ctx.fill(state.stars);
      ctx.globalAlpha = 1;
      ctx.translate(state.x, state.y);
      ctx.scale(state.scale, state.scale);
      ctx.drawImage(state.disk, -state.disk.width / 2, -state.disk.height / 2);

      ctx.strokeStyle = state.spark;
      ctx.lineCap = "round";
      for (let i = 0; i < 14; i++) {
        const angle = (i * 0.918 + state.t * (0.42 - i * 0.015)) % Math.PI;
        const radius = 91 + i * 8.1;
        ctx.globalAlpha = Math.sin(angle) * (0.37 - i * 0.015);
        ctx.lineWidth = 1.65 - i * 0.042;
        ctx.beginPath();
        ctx.ellipse(0, 0, radius, radius * 0.295, TILT, angle, angle + 0.12);
        ctx.stroke();
      }
      ctx.restore();
    },

    destroy(state) {
      if (state.disk) state.disk.width = state.disk.height = 0;
      state.disk = state.stars = null;
    },
  });
})();
