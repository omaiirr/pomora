(() => {
  const { _hexToRgb } = ThemeScenes.__helpers;
  const BACKGROUND = "#111d1c";
  const COPPER = "#c49859";
  const TAU = Math.PI * 2;
  const RIGHT = [
    [[-1, 0.4], [4, 0.4], [5.8, 2.2], [12, 2.2], [14.2, 0], [14.2, -3]],
    [[-1, 1.45], [3.6, 1.45], [5.4, 3.25], [11.7, 3.25], [13.75, 5.3], [15.4, 5.3]],
    [[-1, 5.0], [3.1, 5.0], [4.0, 4.1], [5.7, 4.1]],
    [[-1, 6.0], [3.55, 6.0], [4.5, 5.05], [5.7, 5.05]],
    [[-1, 6.95], [4.05, 6.95], [5, 6], [5.7, 6]],
    [[-1, 8.15], [4.05, 8.15], [5.15, 7.05], [5.7, 7.05]],
    [[8.9, 4.1], [10.2, 4.1], [11.1, 5.0], [11.1, 6.45]],
    [[8.9, 5.05], [9.8, 5.05], [10.14, 5.39], [10.14, 8.1], [11.3, 9.26], [13.3, 9.26]],
    [[8.9, 6], [9.3, 6], [9.3, 8.7], [10.6, 10], [13.3, 10]],
    [[8.9, 7.05], [9, 7.05], [9, 7.55], [8.55, 8], [8.55, 10.1], [10.15, 11.7], [11.2, 11.7]],
    [[-1, 11.4], [3.55, 11.4], [4.8, 10.15], [6.9, 10.15], [7.8, 11.05], [7.8, 13.35]],
  ];
  const LEFT = [
    [[-1, 2.4], [2.1, 2.4], [4.2, 4.5], [4.2, 11], [7.25, 14.05], [13.6, 14.05]],
    [[-1, 3.5], [1.6, 3.5], [3.15, 5.05], [3.15, 11.35], [6.9, 15.1], [11.3, 15.1]],
    [[-1, 4.55], [1.15, 4.55], [2.15, 5.55], [2.15, 11.8], [4.35, 14]],
    [[-1, 6.8], [0.55, 6.8], [1.15, 7.4], [1.15, 10.8]],
    [[5.15, -2], [5.15, 0.15], [6.7, 1.7], [15.2, 1.7]],
    [[6.25, -2], [6.25, -0.35], [7.25, 0.65], [13.1, 0.65]],
    [[-1, 1.3], [2.5, 1.3], [5.4, 4.2], [5.4, 7.2], [7.5, 9.3], [12.4, 9.3]],
    [[-1, 0.3], [2.9, 0.3], [6.5, 3.9], [6.5, 6.9], [8, 8.4], [11.4, 8.4]],
    [[8.15, 5.4], [8.15, 6.75], [8.9, 7.5], [10.6, 7.5]],
    [[-1, 13.1], [1.35, 13.1], [3.35, 15.1], [3.35, 17.2]],
  ];

  const rgba = (color, alpha) => `rgba(${color},${alpha})`;
  const mix = (a, b, t) => a.map((value, i) => Math.round(value + (b[i] - value) * t));

  function drawWash(ctx, w, h, x, y, color, light) {
    const wash = ctx.createRadialGradient(x, y, 0, x, y, Math.min(w, h) * 0.7);
    wash.addColorStop(0, rgba(color, light ? 0.13 : 0.16));
    wash.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);
  }

  function drawTerminal(ctx, [x, y], unit, metal, base, open) {
    ctx.beginPath();
    ctx.arc(x, y, Math.min(3.5, unit * 0.18), 0, TAU);
    ctx.fillStyle = open ? base : metal;
    ctx.fill();
    ctx.strokeStyle = metal;
    ctx.lineWidth = Math.min(1.3, unit * 0.075);
    ctx.stroke();
  }

  function drawChip(ctx, locate, unit, base, edge, light) {
    const [x, y] = locate(8.9, 3.62);
    const width = unit * 3.2, height = unit * 3.93;
    ctx.fillStyle = base;
    ctx.fillRect(x, y, width, height);
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(edge, 0.42);
    ctx.strokeRect(x, y, width, height);
    ctx.strokeStyle = rgba(edge, 0.13);
    ctx.strokeRect(x + unit * 0.36, y + unit * 0.36, width - unit * 0.72, height - unit * 0.72);
    ctx.fillStyle = rgba(edge, light ? 0.45 : 0.68);
    for (const pinY of [4.1, 5.05, 6, 7.05]) {
      const left = locate(8.9, pinY);
      const right = locate(5.7, pinY);
      ctx.fillRect(left[0] - unit * 0.12, left[1] - unit * 0.085, unit * 0.3, unit * 0.17);
      ctx.fillRect(right[0] - unit * 0.18, right[1] - unit * 0.085, unit * 0.3, unit * 0.17);
    }
    drawTerminal(ctx, locate(8.25, 4.3), unit * 0.72, rgba(edge, 0.68), base, false);
  }

  function etch(ctx, source, locate, unit, metal, edge, base, light, contrast) {
    const highlight = ctx.createLinearGradient(...locate(0, 1), ...locate(14, 11));
    highlight.addColorStop(0, rgba(metal, 0.48));
    highlight.addColorStop(0.26, rgba(edge, 0.65));
    highlight.addColorStop(0.53, rgba(metal, 0.29));
    highlight.addColorStop(0.78, rgba(edge, 0.62));
    highlight.addColorStop(1, rgba(metal, 0.38));
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const shadow = rgba([0, 0, 0], light ? 0.12 : 0.55);
    const terminal = rgba(edge, 0.81);

    return source.map((route, i) => {
      const points = route.map(([x, y]) => locate(x, y));
      const lengths = [0];
      ctx.beginPath();
      ctx.moveTo(...points[0]);
      for (let j = 1; j < points.length; j++) {
        const [x, y] = points[j], [prevX, prevY] = points[j - 1];
        lengths.push(lengths[j - 1] + Math.hypot(x - prevX, y - prevY));
        ctx.lineTo(x, y);
      }
      ctx.globalAlpha = contrast * (i % 3 === 0 ? 1 : 0.76);
      ctx.lineWidth = Math.min(3.3, unit * 0.15);
      ctx.strokeStyle = shadow;
      ctx.stroke();
      ctx.lineWidth = Math.min(1.45, unit * 0.08);
      ctx.strokeStyle = highlight;
      ctx.stroke();
      const end = route[route.length - 1];
      if (end[1] >= 0 && (source !== RIGHT || end[0] > 9))
        drawTerminal(ctx, points[points.length - 1], unit, terminal, base, i % 4 !== 2);
      ctx.globalAlpha = 1;
      return { points, lengths, distance: lengths[lengths.length - 1] };
    });
  }

  function signalPoint(route, progress) {
    const { points, lengths } = route;
    const position = progress * route.distance;
    let end = 1;
    while (position > lengths[end]) end++;
    const fraction = (position - lengths[end - 1]) / (lengths[end] - lengths[end - 1]);
    const [startX, startY] = points[end - 1], [endX, endY] = points[end];
    return [startX + (endX - startX) * fraction, startY + (endY - startY) * fraction];
  }

  ThemeScenes.register("circuitgarden", {
    label: "Circuit Garden",
    defaults: { color: COPPER, speed: 0.75, density: 3, intensity: 82 },
    presetBgColors: [BACKGROUND, "#101a26", "#261a23", "#e5e8df"],
    presetCombos: [
      { color: COPPER, bg: BACKGROUND },
      { color: "#92bac7", bg: "#101a26" },
      { color: "#bf8b93", bg: "#261a23" },
      { color: "#866f47", bg: "#e5e8df" },
    ],
    options: [
      { key: "speed", label: "Signal Speed", type: "range", min: 0.25, max: 1.75, step: 0.25 },
      { key: "density", label: "Signals", type: "range", min: 1, max: 5, step: 1 },
      { key: "intensity", label: "Trace Contrast", type: "range", min: 40, max: 100, step: 2 },
      { key: "color", label: "Trace Color", type: "color" },
    ],

    init(state, w, h, opts) {
      const base = _hexToRgb(opts.bgColor || BACKGROUND);
      const tint = _hexToRgb(opts.color || COPPER);
      const background = `rgb(${base})`;
      const light = base[0] * 0.2126 + base[1] * 0.7152 + base[2] * 0.0722 >= 140;
      const metal = mix(tint, light ? [39, 40, 35] : base, light ? 0.43 : 0.12);
      const edge = mix(metal, light ? [54, 54, 41] : [255, 228, 188], 0.33);
      const intensity = Number.isFinite(opts.intensity) ? opts.intensity : 82;
      const count = Number.isFinite(opts.density) ? Math.round(opts.density) : 3;
      const contrast = Math.max(0.4, Math.min(1, intensity / 100));
      const portrait = w < h;
      const unit = Math.min(w, h) * (portrait ? 0.031 : 0.0275);
      const board = document.createElement("canvas");
      const scale = Math.min(1, 1700 / w, 1100 / h);
      board.width = Math.max(1, Math.round(w * scale));
      board.height = Math.max(1, Math.round(h * scale));
      const ctx = board.getContext("2d", { alpha: false });
      ctx.scale(board.width / w, board.height / h);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, w, h);
      drawWash(ctx, w, h, w, h * 0.12, tint, light);
      drawWash(ctx, w, h, 0, h * 0.94, tint, light);
      const right = (x, y) => [w - x * unit, h * (portrait ? 0.014 : 0.095) + y * unit];
      const left = (x, y) => [x * unit, h * 0.99 - y * unit];
      const rightTraces = etch(ctx, RIGHT, right, unit, metal, edge, background, light, contrast);
      const leftTraces = etch(ctx, LEFT, left, unit, metal, edge, background, light, contrast);
      drawChip(ctx, right, unit, background, edge, light);
      state.board = board;
      state.speed = Math.min(1.75, Math.max(0.25, Number.isFinite(opts.speed) ? opts.speed : 0.75));
      state.time = 0;
      state.signalColor = rgba(mix(tint, light ? [29, 37, 33] : [255, 244, 209], 0.55), 1);
      state.signals = [
        { route: rightTraces[1], phase: 0.58, rate: 0.037 },
        { route: leftTraces[0], phase: 0.33, rate: 0.033 },
        { route: rightTraces[7], phase: 0.69, rate: 0.039 },
        { route: leftTraces[6], phase: 0.72, rate: 0.041 },
        { route: leftTraces[4], phase: 0.44, rate: 0.034 },
      ].slice(0, Math.min(5, Math.max(1, count)));
    },

    draw(ctx, w, h, state, _opts, dt) {
      ctx.drawImage(state.board, 0, 0, w, h);
      state.time = (state.time + dt * state.speed) % 1000;
      ctx.fillStyle = state.signalColor;
      for (const { route, phase, rate } of state.signals) {
        const progress = (phase + state.time * rate) % 1;
        const fade = Math.min(1, progress * 12, (1 - progress) * 12);
        for (let i = 2; i >= 0; i--) {
          const [x, y] = signalPoint(route, Math.max(0, progress - i * 3.4 / route.distance));
          ctx.globalAlpha = fade * (0.7 - i * 0.23);
          ctx.beginPath();
          ctx.arc(x, y, 1.7 - i * 0.36, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    },

    destroy(state) {
      if (state.board) state.board.width = 0;
    },
  });
})();
