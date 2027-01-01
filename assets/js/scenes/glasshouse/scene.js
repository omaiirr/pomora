(() => {
  const { _hexToRgb } = ThemeScenes.__helpers;
  const SKY = "#091713";
  const FERN = "#78c89a";
  const TAU = Math.PI * 2;
  const FROND_WIDTH = 360;
  const FROND_HEIGHT = 520;
  const ROOT_X = 176;
  const ROOT_Y = 506;
  const rgba = (color, opacity) => `rgba(${color},${opacity})`;
  const mix = (a, b, weight) => a.map((value, i) => Math.round(value + (b[i] - value) * weight));

  function makeSky(w, h, background, tint, light) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(w, 780);
    canvas.height = Math.min(h, 620);
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.scale(canvas.width, canvas.height);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 1, 1);

    const warm = mix(tint, [231, 222, 169], 0.56);
    const glow = ctx.createRadialGradient(0.82, 0.06, 0, 0.82, 0.06, 0.8);
    glow.addColorStop(0, rgba(warm, light ? 0.28 : 0.34));
    glow.addColorStop(0.45, rgba(tint, light ? 0.065 : 0.10));
    glow.addColorStop(1, rgba(tint, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1, 1);

    // Reflections follow the same angle as the glass mullions.
    const reflection = ctx.createLinearGradient(0, 0, 0.92, 0.74);
    reflection.addColorStop(0, rgba(tint, 0));
    reflection.addColorStop(0.67, rgba(warm, 0.04));
    reflection.addColorStop(1, rgba(warm, light ? 0.045 : 0.12));
    ctx.fillStyle = reflection;
    for (const left of [0.44, 0.69, 0.94]) {
      ctx.beginPath();
      ctx.moveTo(left, 0);
      ctx.lineTo(left + 0.18, 0);
      ctx.lineTo(left - 0.27, 0.79);
      ctx.lineTo(left - 0.37, 0.94);
      ctx.closePath();
      ctx.fill();
    }
    return canvas;
  }

  function stemX(t) {
    return ROOT_X + 65 * t * t - 16 * t;
  }

  function makeFrond(tint, light) {
    const canvas = document.createElement("canvas");
    canvas.width = FROND_WIDTH;
    canvas.height = FROND_HEIGHT;
    const ctx = canvas.getContext("2d");
    const shadow = mix(tint, [13, 37, 26], light ? 0.72 : 0.49);
    const mid = mix(tint, [32, 63, 37], light ? 0.45 : 0.14);
    const edge = mix(tint, [241, 236, 179], light ? 0.14 : 0.4);
    const stem = ctx.createLinearGradient(ROOT_X, ROOT_Y, stemX(1), 18);
    stem.addColorStop(0, rgba(shadow, 0.23));
    stem.addColorStop(0.58, rgba(mid, 0.9));
    stem.addColorStop(1, rgba(edge, 0.82));
    ctx.strokeStyle = stem;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(ROOT_X, ROOT_Y);
    ctx.quadraticCurveTo(ROOT_X - 8, 254, stemX(1), 18);
    ctx.stroke();

    for (let row = 0; row < 19; row++) {
      for (const side of [-1, 1]) {
        const t = 0.15 + row * 0.043 + (side > 0 ? 0.012 : 0);
        const x = stemX(t);
        const y = ROOT_Y - 488 * t;
        const length = 153 * Math.sin(t * Math.PI) ** 0.93 * (1 - t * 0.42);
        const lift = length * (0.14 + t * 0.37);
        const breadth = (8 + length * 0.056) * (1 - 0.45 * t);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(side, 1);

        const blade = ctx.createLinearGradient(0, -breadth, length * 0.43, breadth);
        blade.addColorStop(0, rgba(edge, 0.9));
        blade.addColorStop(0.36, rgba(mid, 0.93));
        blade.addColorStop(1, rgba(shadow, 0.84));
        ctx.fillStyle = blade;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(length * 0.28, -breadth * 1.5, length * 0.63, -lift - breadth, length, -lift);
        ctx.bezierCurveTo(length * 0.73, -lift + breadth * 0.9, length * 0.25, breadth, 0, 0);
        ctx.fill();

        ctx.strokeStyle = rgba(edge, 0.54);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(length * 0.58, -lift * 0.36, length * 0.91, -lift);
        ctx.stroke();
        if (row % 4 === 1 && length > 46) {
          ctx.fillStyle = rgba([237, 247, 222], light ? 0.35 : 0.69);
          ctx.beginPath();
          ctx.ellipse(length * 0.62, -lift * 0.6, 2.6, 1.45, -0.34, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    return canvas;
  }

  ThemeScenes.register("glasshouse", {
    label: "Glasshouse",
    defaults: { density: 5, speed: 0.65, scale: 1, color: FERN },
    presetBgColors: [SKY, "#0d171e", "#171316", "#101c12", "#e4ebdc"],
    presetCombos: [
      { color: FERN, bg: SKY },
      { color: "#a2c6be", bg: "#0d171e" },
      { color: "#d9a77d", bg: "#171316" },
      { color: "#a8cf72", bg: "#101c12" },
      { color: "#477b57", bg: "#e4ebdc" },
    ],
    options: [
      { key: "density", label: "Fronds", type: "range", min: 2, max: 8, step: 1 },
      { key: "speed", label: "Breeze", type: "range", min: 0.15, max: 2, step: 0.05 },
      { key: "scale", label: "Size", type: "range", min: 0.6, max: 1.4, step: 0.1 },
      { key: "color", label: "Fern Color", type: "color" },
    ],

    init(state, w, h, opts) {
      const background = opts.bgColor || SKY;
      const [r, g, b] = _hexToRgb(background);
      const light = r * 0.2126 + g * 0.7152 + b * 0.0722 >= 140;
      const tint = _hexToRgb(opts.color || FERN);
      state.sky = makeSky(w, h, background, tint, light);
      state.frond = makeFrond(tint, light);
      state.time = 0;
      state.fronds = [];
      const count = Math.max(2, Math.min(8, Math.round(opts.density ?? 5)));
      const portrait = w < h;
      const height = (portrait
        ? Math.min(w * 1.42, Math.max(h * 0.32, h - 301))
        : Math.min(h * 0.77, w * 0.96)) * (opts.scale ?? 1);

      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        const tier = Math.floor(i / 2);
        state.fronds.push({
          side,
          x: side === 1 ? w * (0.11 + tier * 0.022) : w * (0.94 - tier * 0.017),
          y: h * (1.04 + tier * 0.038),
          size: height / FROND_HEIGHT * (1 - tier * 0.155),
          spread: portrait ? 0.72 : 1,
          lean: side * (-0.27 + tier * 0.24),
          phase: i * 1.24,
          opacity: (light ? 0.72 : 0.75) - tier * 0.12,
        });
      }
      state.fronds.reverse();
    },

    draw(ctx, w, h, state, opts, dt) {
      ctx.drawImage(state.sky, 0, 0, w, h);
      state.time += dt * (opts.speed ?? 0.65);
      for (const fern of state.fronds) {
        ctx.save();
        ctx.translate(fern.x, fern.y);
        ctx.rotate(fern.lean + Math.sin(state.time * 0.86 + fern.phase) * 0.035);
        ctx.scale(fern.size * fern.side * fern.spread, fern.size);
        ctx.globalAlpha = fern.opacity;
        ctx.drawImage(state.frond, -ROOT_X, -ROOT_Y);
        ctx.restore();
      }
    },

    destroy(state) {
      if (state.sky) state.sky.width = 0;
      if (state.frond) state.frond.width = 0;
    },
  });
})();
