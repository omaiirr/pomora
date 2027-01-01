---
layout: privacy
title: Privacy
permalink: /privacy/
description: How Pomora stores your study data, handles calendar connections and loads outside resources.
updated: 28 December 2026
---

## What stays in your browser

Pomora runs in your browser. You do not need an account, and your timer, planner, notes and study history stay on this device unless you choose to connect a calendar or download a backup.

Browser storage holds your tasks, sessions, notes, local calendar events, goals and preferences. Uploaded audio and custom theme media stay there too. Study Analytics reads your saved focus sessions to build your charts and totals. Pomora itself does not use web analytics.

To remove individual records, use the delete controls in the app. To remove everything stored for this site, clear its data in your browser. **Reset all settings** removes preferences but keeps study content.

> Backups are files you download, so they stay wherever you save them. A workspace backup can contain notes, study history and uploaded media. Only share one with someone you trust.

## Google Calendar

When you choose **Connect**, your browser loads Google Identity Services and opens Google's consent screen. Pomora asks to read and edit calendars. If you turn editing down, you can still keep a read-only connection.

With read access, Pomora loads calendar names, identifiers, permissions and event details so it can show your events in Planner. The event list includes titles, dates, times and the fields needed to decide which actions are available. It asks for at most one attendee per event and does not display guest information. Events with guests stay out of Pomora's editor. If you choose **Move to Pomora**, Pomora fetches the full event to check whether a local copy would lose any details. Google receives the changes you choose to save there.

Google's access token is kept in this tab's session storage so a reload keeps you connected. Fetched events live only in the open page's memory. Neither goes into local storage or a workspace backup. **Disconnect** clears the token and events and asks Google to revoke access. You can also remove Pomora under [Google Account permissions](https://myaccount.google.com/connections). Closing the tab clears the stored token.

Events you copy into Pomora become local records and can be included in a backup. Pomora stores hashed transfer references in this browser to avoid duplicate copies. Events saved to Google stay in Google until you delete them there. Google handles its service under the [Google Privacy Policy](https://policies.google.com/privacy).

## Outlook Calendar

When you choose **Connect**, Microsoft opens a sign-in page for a personal, work or school account. Pomora asks for read and write calendar access. If you only grant read access, you can enable editing later.

Pomora reads calendar names and events directly from Microsoft Graph in your browser. It only writes to Outlook when you choose an action, and it never sends guest updates.

Outlook's access token stays in the open page's memory. A refresh token is kept in this tab's session storage so the connection can renew while the tab is open. Both are discarded when you close the tab, and neither is included in a workspace backup. **Disconnect** clears the session, removes the stored refresh token and asks Microsoft to revoke it.

Events you copy into Pomora become local records and can be included in a workspace backup. Microsoft handles its service under the [Microsoft Privacy Statement](https://privacy.microsoft.com/privacystatement).

## Network requests

This site is hosted on Vercel at `omairr.is-a.dev` and on GitHub Pages. The GitHub Pages address redirects to `omairr.is-a.dev`. Both hosts keep standard request logs, including IP addresses, for security and abuse prevention. See [Vercel's privacy policy](https://vercel.com/legal/privacy-policy) and [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

The app also loads a font stylesheet from Google Fonts and an icon stylesheet from Cloudflare's CDN. Those requests share your IP address and basic browser information with those providers. If you set a background image or video from a web address, your browser connects to that host as well.

## Shared themes

Theme share links can include background images or video. Treat a link that contains personal media as a file you are sharing.

New theme links put the theme data after the <code>#</code> in the address. Browsers do not send that part to the web server. Older links may still include the payload before the <code>#</code>, which means the host can see it. When you open a shared link, Pomora asks before loading any media from an outside host.

## Contact

Questions about how Pomora handles data? [Email me](mailto:{{ site.author.email }}), message me on Discord at **omairr**, or find me on my socials through [my portfolio](https://omairr.is-a.dev/).
