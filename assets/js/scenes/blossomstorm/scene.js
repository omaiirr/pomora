(() => {
  const { _hexToRgb } = ThemeScenes.__helpers;
  const TAU = Math.PI * 2;
  const PINK = "#ec4899";
  const SKY = "#020617";
  const SPRITE_SIZE = 64;

  function rgba(rgb, alpha) {
    return `rgba(${rgb.join(",")},${alpha})`;
  }

  function ribbonY(progress, lane, portrait) {
    const bow = 4 * progress * (1 - progress);
    if (lane === 0)
      return (portrait ? 0.22 : 0.26) - 0.17 * progress - 0.11 * bow;
    return (portrait ? 0.86 : 0.92) - 0.25 * progress + 0.035 * bow;
  }

  function paintHaze(ctx, x, y, width, height, angle, rgb, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(width, height);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, rgba(rgb, alpha));
    glow.addColorStop(0.5, rgba(rgb, alpha * 0.37));
    glow.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  function makeBackdrop(w, h, dpr, background, tint) {
    const canvas = document.createElement("canvas");
    // Bound the backdrop bitmap on large displays while preserving phone detail.
    const ratio = Math.min(dpr, Math.sqrt(3000000 / (w * h)));
    canvas.width = Math.ceil(w * ratio);
    canvas.height = Math.ceil(h * ratio);
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.scale(canvas.width / w, canvas.height / h);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);

    const [r, g, b] = _hexToRgb(background);
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b >= 140;
    const opacity = light ? 0.14 : 0.37;
    const tilt = -Math.atan2(h * 0.23, w);
    paintHaze(ctx, w * 0.78, h * 0.09, w * 0.68, h * 0.23, tilt, tint, opacity);
    paintHaze(ctx, w * 0.24, h * 0.88, w * 0.68, h * 0.3, tilt, tint, opacity);
    paintHaze(ctx, w * 0.82, h * 0.72, w * 0.48, h * 0.24, tilt, tint, opacity * 0.5);
    return canvas;
  }

  function petalPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(0, 25);
    ctx.bezierCurveTo(-7, 12, -25, 2, -23, -14);
    ctx.bezierCurveTo(-22, -28, -8, -31, -1, -22);
    ctx.bezierCurveTo(7, -32, 21, -26, 22, -13);
    ctx.bezierCurveTo(23, 3, 8, 14, 0, 25);
    ctx.closePath();
  }

  function makeSprite(tint, fullBlossom) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SPRITE_SIZE;
    const ctx = canvas.getContext("2d");
    ctx.translate(SPRITE_SIZE / 2, SPRITE_SIZE / 2);

    function paintPetal() {
      const color = ctx.createLinearGradient(-15, -25, 11, 23);
      color.addColorStop(0, "rgba(255,244,249,0.97)");
      color.addColorStop(0.42, rgba(tint, 0.92));
      color.addColorStop(1, rgba(tint, 0.28));
      ctx.fillStyle = color;
      petalPath(ctx);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,244,249,0.22)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 18);
      ctx.quadraticCurveTo(-7, -3, -3, -19);
      ctx.stroke();
    }

    if (fullBlossom) {
      for (let i = 0; i < 5; i++) {
        ctx.save();
        ctx.rotate(i * TAU / 5);
        ctx.translate(0, -15);
        ctx.scale(0.49, 0.56);
        paintPetal();
        ctx.restore();
      }
      ctx.fillStyle = "rgba(255,244,249,0.84)";
      ctx.beginPath();
      ctx.arc(0, 0, 2.6, 0, TAU);
      ctx.fill();
    } else {
      paintPetal();
    }
    return canvas;
  }

  ThemeScenes.register("blossomstorm", {
    label: "Blossom Storm",
    defaults: { density: 110, speed: 1, color: PINK, scale: 1 },
    presetBgColors: [SKY, "#000000", "#1a1226", "#16122a", "#0f172a", "#2a1222"],
    presetCombos: [
      { color: PINK, bg: SKY },
      { color: "#f8fafc", bg: "#1a1226" },
      { color: "#fbbf24", bg: "#16122a" },
      { color: "#a78bfa", bg: "#1a0a2e" },
      { color: "#fdba74", bg: "#2a1222" },
      { color: "#f43f5e", bg: "#1c0c10" },
    ],
    options: [
      { key: "density", label: "Petals", type: "range", min: 40, max: 300, step: 10 },
      { key: "speed", label: "Wind", type: "range", min: 0.3, max: 3, step: 0.1 },
      { key: "scale", label: "Petal Size", type: "range", min: 0.5, max: 2, step: 0.1 },
      { key: "color", label: "Blossom Color", type: "color" },
    ],

    init(state, w, h, opts) {
      state.time = 0;
      state.portrait = w < h;
      state.tint = _hexToRgb(opts.color || PINK);
      state.sprites = [makeSprite(state.tint, false), makeSprite(state.tint, true)];
      const size = Math.min(1.3, Math.max(0.23, Math.min(w, h) / 590)) * (opts.scale ?? 1);
      const count = Math.min(300, Math.max(0, Math.round(opts.density ?? 110)));
      state.petals = Array.from({ length: count }, () => {
        const depth = Math.random() ** 1.7;
        const offset = Math.random() + Math.random() - 1;
        const bloom = depth > 0.32 && Math.random() < 0.14;
        return {
          progress: Math.random(),
          lane: Math.random() < 0.45 ? 0 : 1,
          offset,
          stray: Math.random() < 0.15,
          phase: Math.random() * TAU,
          rate: (0.016 + depth * 0.043) * (0.8 + Math.random() * 0.4),
          spin: (Math.random() - 0.5) * (0.9 + depth * 2),
          size: (5 + 22 * depth) * size * (bloom ? 1.3 : 1),
          opacity: 0.24 + depth * 0.67,
          sprite: state.sprites[bloom ? 1 : 0],
        };
      });
      // Nearby petals pass in front of the smaller, quieter ones.
      state.petals.sort((a, b) => a.size - b.size);
    },

    draw(ctx, w, h, state, opts, dt) {
      if (!state.backdrop) {
        state.backdrop = makeBackdrop(
          w, h, ctx.getTransform().a, opts.bgColor || SKY, state.tint,
        );
      }
      ctx.drawImage(state.backdrop, 0, 0, w, h);

      const delta = dt * (opts.speed ?? 1);
      state.time += delta;
      const gust = 0.84 + 0.22 * Math.sin(state.time * 0.57);
      for (const petal of state.petals) {
        petal.progress = (petal.progress + delta * gust * petal.rate) % 1;
        const x = petal.progress * 1.32 - 0.16;
        const flutter = Math.sin(petal.phase + state.time * 1.15);
        const y = petal.stray
          ? 0.51 + petal.offset * 0.43 + 0.1 * (0.5 - petal.progress)
          : ribbonY(petal.progress, petal.lane, state.portrait) + petal.offset * 0.15;
        const py = y + flutter * 0.019;
        const px = x * w;
        if (px < -petal.size || px > w + petal.size) continue;
        const quietCenter = Math.max(0, 1 - Math.abs(x - 0.5) * 2.5)
          * Math.max(0, 1 - Math.abs(py - (state.portrait ? 0.28 : 0.46)) * 3.4);
        const roll = 0.5 + 0.5 * Math.abs(Math.cos(petal.phase * 1.7 + state.time * 0.94));
        const width = petal.size * roll;

        ctx.save();
        ctx.translate(px, py * h);
        ctx.rotate(petal.phase + petal.spin * state.time);
        ctx.globalAlpha = petal.opacity * (1 - quietCenter * 0.83);
        ctx.drawImage(petal.sprite, -width / 2, -petal.size / 2, width, petal.size);
        ctx.restore();
      }
    },

    destroy(state) {
      if (state.backdrop) state.backdrop.width = 0;
      if (state.sprites) {
        for (const sprite of state.sprites) sprite.width = 0;
      }
      state.backdrop = null;
    },
  });
})();
