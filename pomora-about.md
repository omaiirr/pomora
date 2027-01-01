---
published: false
# Archived predecessor; pomora/about/index.html owns the public route.
layout: landing
title: About Pomora
permalink: /pomora/about/
description: A free Pomodoro timer with a task list, subject tags and a study history that stays in your browser.
---
<main id="main" tabindex="-1">
  <section class="hero" aria-labelledby="hero-title">
    <p class="eyebrow hero-eyebrow"><span aria-hidden="true"></span>A little structure. A clearer mind.</p>
    <h1 id="hero-title">Make room for<br><span>deep focus.</span></h1>
    <p class="hero-description">Your timer, tasks and study history. One quiet space<br class="desktop-break"> to give the next thing your full attention.</p>
    <a class="button button-primary" href="{{ '/' | relative_url }}">Open Pomora <span aria-hidden="true">↗</span></a>
    <p class="hero-note">Free to use. No Pomora account needed.</p>

    <figure class="preview-stage">
      <div class="app-preview" role="img" aria-label="Illustration of Pomora’s timer and planner: a 25-minute Mathematics focus block, with sample study tasks. Not a screenshot of the live app.">
        <div class="preview-toolbar"><span class="preview-brand"><span class="brand-symbol"></span>Pomora</span><span class="preview-status"><i></i>Your study space</span><span class="preview-menu">···</span></div>
        <div class="preview-body">
          <div class="preview-sidebar">
            <div class="sidebar-heading"><span>YOUR PLAN</span><span>+</span></div>
            <p class="sidebar-title">One thing at a time.</p>
            <div class="task-row"><span class="task-check checked">✓</span><span class="task-complete">Review lecture notes<small>Mathematics</small></span></div>
            <div class="task-row current-task"><span class="task-check"></span><span>Practice problem set<small><i></i>Mathematics</small></span></div>
            <div class="task-row"><span class="task-check"></span><span>Read the next chapter<small>Physics</small></span></div>
            <div class="sidebar-bottom"><span class="tiny-clock" aria-hidden="true"></span>Small steps add up.</div>
          </div>
          <div class="timer-preview">
            <div class="mode-switch"><span class="selected-mode">Focus</span><span>Short break</span><span>Long break</span></div>
            <div class="timer-label"><i></i>MATHEMATICS</div>
            <div class="timer-digits">25<span>:</span>00</div>
            <p class="timer-caption">A fresh block. A clear intention.</p>
            <div class="mock-start"><span aria-hidden="true">▶</span> Start focus</div>
            <span class="timer-bottom">FOCUS ON WHAT’S NEXT</span>
          </div>
        </div>
      </div>
      <div class="floating-card" aria-hidden="true"><span class="floating-icon">✓</span><div>A moment for progress.<small>One focus block at a time.</small></div></div>
      <figcaption>Interface illustration · Sample tasks · Open Pomora to use the app</figcaption>
    </figure>
  </section>

  <section class="essentials section-width" id="features" aria-labelledby="features-title">
    <div class="section-heading"><p class="eyebrow">LESS FRICTION. MORE FOCUS.</p><h2 id="features-title">Everything you need.<br><span>Space for what matters.</span></h2></div>
    <div class="feature-grid">
      <article class="feature-card"><span class="feature-number">01 / FOCUS</span><h3>Find your rhythm.</h3><p>Begin with a 25-minute focus block. Take a short or long break, and adjust the lengths to suit your day.</p><div class="feature-detail"><span class="detail-dot"></span>One block at a time</div></article>
      <article class="feature-card"><span class="feature-number">02 / PLAN</span><h3>Keep the next step close.</h3><p>Give your tasks a place to live, with due dates and active or done states. Less to hold in your head.</p><div class="feature-detail"><span class="detail-check">✓</span>A little more clarity</div></article>
      <article class="feature-card"><span class="feature-number">03 / REFLECT</span><h3>See your effort add up.</h3><p>With statistics enabled, completed sessions build a history of your study time, subjects and streak.</p><div class="feature-detail"><span class="detail-bars"><i></i><i></i><i></i></span>Your progress, in perspective</div></article>
    </div>
  </section>

  <section class="data-section section-width" aria-labelledby="data-title">
    <div class="data-copy"><p class="eyebrow">ON YOUR DEVICE</p><h2 id="data-title">Your study history.<br><span>At home in your browser.</span></h2><p>Pomora saves sessions, tasks and settings in this browser.</p><p>Keep a copy of your session history with <strong>Export CSV</strong>. Use <strong>Import CSV</strong> to bring those sessions into another browser or device.</p><p class="storage-note">Clearing site data deletes your history. Private browsing usually discards it when the session ends. CSV backs up sessions, not tasks or settings.</p></div>
    <div class="data-visual">
      <div class="storage-card" role="img" aria-label="Illustration of browser-local session storage and CSV transfer, rather than cloud sync.">
        <div class="storage-symbol" aria-hidden="true"><span></span><span></span><span></span></div><span class="storage-label">SAVED LOCALLY</span><h3>A space of your own.</h3><p>This browser. This device.</p><div class="storage-file"><span class="file-icon" aria-hidden="true">↗</span><div>study-sessions.csv<small>Your session history, to keep.</small></div><span class="file-badge">CSV</span></div>
      </div>
      <p class="illustration-note">Storage &amp; export illustration</p>
    </div>
    <div class="analytics-note"><span class="info-icon" aria-hidden="true">i</span><p>Pomora has no web analytics. Read the <a href="{{ '/privacy/' | relative_url }}" class="privacy-link" style="text-decoration: underline">privacy notice</a> for how browser storage, external fonts and icons, and optional Google Calendar access work.</p></div>
  </section>

  <section class="faq-section section-width" id="faq" aria-labelledby="faq-title">
    <div class="section-heading"><p class="eyebrow">A FEW DETAILS</p><h2 id="faq-title">Good questions.<br><span>Clear answers.</span></h2></div>
    <div class="faq-list">
      <details><summary>Is Pomora really free?<span class="faq-toggle" aria-hidden="true"></span></summary><p>Yes. The timer and study tools work without an account. If you connect Google Calendar, Google asks you to sign in and grant access.</p></details>
      <details><summary>Can I take my history to another device?<span class="faq-toggle" aria-hidden="true"></span></summary><p>Yes. Open the statistics view and choose Export CSV. On the other browser or device, open Pomora’s statistics view, choose Import CSV and select that file. This transfers session history; tasks and settings stay in their original browser.</p></details>
      <details><summary>What happens if I clear my browser data?<span class="faq-toggle" aria-hidden="true"></span></summary><p>Clearing this site’s stored data deletes your history, tasks and settings. There is no cloud copy to restore from. Export a CSV first to keep your sessions. A different browser has separate storage and does not automatically receive your history.</p></details>
      <details><summary>Can I use it without an internet connection?<span class="faq-toggle" aria-hidden="true"></span></summary><p>Once the app has loaded, the timer can keep counting if your connection drops. There is no dedicated offline cache, so don’t rely on opening or reloading it offline. External fonts and icons may be unavailable. Saved history stays in this browser unless its site data is cleared.</p></details>
      <details><summary>Will it work on my phone?<span class="faq-toggle" aria-hidden="true"></span></summary><p>Pomora is designed for current mobile browsers and adapts to smaller screens. Open it in your browser; there’s no app to install.</p></details>
    </div>
  </section>
  <section class="closing section-width" aria-labelledby="closing-title"><span class="brand-symbol" aria-hidden="true"></span><h2 id="closing-title">A fresh start.<br><span>Twenty-five minutes away.</span></h2><a class="button button-primary" href="{{ '/' | relative_url }}">Open Pomora <span aria-hidden="true">↗</span></a><p>Just you, and the next thing.</p></section>
</main>
