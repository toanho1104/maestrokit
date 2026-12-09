---
"maestrokit": minor
---

Next.js projects now get a core stack skill, `nextjs-core`. `maestrokit detect` and the learn step offer it when `package.json` depends on `next`, and `maestrokit skills add nextjs-core` installs it. It is short: it sends the agent to the Next.js docs that match the installed version first (the bundled docs on Next.js 16.2 and later), then holds a few rules for the server/client boundary, secrets, Server Actions, caching, errors and screen states.
