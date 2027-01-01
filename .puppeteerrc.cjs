/**
 * The harness always launches Helium explicitly (POMORA_CHROME, default
 * /opt/helium-browser-bin/chrome), so Puppeteer's own Chromium download is dead
 * weight (~150 MB) during install. See tests/run.mjs.
 */
module.exports = {
  skipDownload: true,
};
