# maestrokit

AI coding agents that build features the right way: the agent asks instead of guessing, an independent tester writes
the tests first, and a knowledge tree keeps the agent on the right files as the project grows. For React Native (bare
and Expo), Flutter and Next.js apps. Status: beta.

Two editions, one engine:

| | For | Start |
|---|---|---|
| [**maestrokit**](https://www.npmjs.com/package/maestrokit) | developers who read the code: requirement and plan gates, `/mk-feat`, `/mk-fix`; Claude Code (Codex, Antigravity, Cursor: experimental) | `npx maestrokit@beta init` · [guide](packages/dev/README.md) |
| [**maestrokit-vibe**](https://www.npmjs.com/package/maestrokit-vibe) | people who build an app by chatting with Claude Code and never read the code: one small part at a time, a restore point after each | `npx maestrokit-vibe@beta init` · [guide](packages/vibe/README.md) |

## Packages

This repository is an npm workspace.

| Folder | npm package | What it is |
|---|---|---|
| `packages/dev` | [`maestrokit`](https://www.npmjs.com/package/maestrokit) | The CLI (`init`, `update`, `uninstall`) and the commands, agents, rules and skills it installs |
| `packages/vibe` | [`maestrokit-vibe`](https://www.npmjs.com/package/maestrokit-vibe) | The chat-first edition: an assistant, a developer and a tester agent, hooks that keep the flow, the same skills |
| `packages/core` | `@maestrokit/core` — internal, not on npm | The shared engine, bundled into each edition's build |

## Development

Needs Node.js 22.12 or newer.

```sh
npm ci
npm run build
npm test
```

`npm run lint`, `npm run typecheck` and `npm run check:skills` also run from the root and cover every package. The
built CLIs are `packages/dev/dist/cli.js` and `packages/vibe/dist/cli.js`.

## License

[MIT](LICENSE)
