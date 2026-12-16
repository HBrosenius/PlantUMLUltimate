---
title: The page may connect only to a fixed list of known hosts; deployers add others at build time
author: HBrosenius
date: 2026-12-15
branch: main
cost: { minutes: 5, tokens: 165889 }
id: l-b4f680a1
scope: repo
status: active
src: agent
touches:
  - apps/web/index.html
  - apps/web/vite.config.ts
---

## Decided
- The web app's content security policy allows connections only to the hosts the app is known to use (AI providers, GitHub, gitlab.com, the Jira and collaboration Workers), not to any https/wss address. A deployer adds others, such as a self-hosted GitLab server or a custom collaboration server, through a build-time setting; each entry is validated so it can't add other policy directives.
- Reason: remembered AI keys and Git tokens are kept in plain text in the browser, so a broad connect-src would let any future script injection send them anywhere.

## Tried and ruled out
- Keeping `connect-src https: wss:` and only encrypting stored keys: weaker, because injected script runs in the page and can use the keys anyway.
- A fixed list with no extras: would drop support for self-hosted GitLab and custom collaboration servers, which the app offers in its settings.

## Watch out
- Self-hosted GitLab and custom collaboration servers only work in builds that list them; the app should say which host is blocked rather than show a generic network error.
- The policy is a <meta> tag, so it can't change at run time; don't add a stricter connect-src to the Cloudflare response header, because browsers enforce both.

In the code:
- apps/web/index.html meta CSP; apps/web/vite.config.ts builds it (dev server adds ws: and localhost).
- Security audit 2026-12-15, finding S5.
