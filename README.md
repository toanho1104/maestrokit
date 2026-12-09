# maestrokit

A closed, two-agent feature flow for solo developers, running inside your AI coding tool: the agent asks instead of
guessing, an independent tester writes the tests first, and a knowledge tree keeps the agent on the right files.
For React Native (bare and Expo) and Flutter apps. Status: beta.

```sh
npx maestrokit@beta init
```

The full guide — install, commands, flows and skills — is in [packages/dev/README.md](packages/dev/README.md).

## Packages

This repository is an npm workspace.

| Folder | npm package | What it is |
|---|---|---|
| `packages/dev` | [`maestrokit`](https://www.npmjs.com/package/maestrokit) | The CLI (`init`, `update`, `uninstall`) and the commands, agents, rules and skills it installs |
| `packages/core` | `@maestrokit/core` — internal, not on npm | The shared engine, bundled into each edition's build |

## Development

Needs Node.js 22.12 or newer.

```sh
npm ci
npm run build
npm test
```

`npm run lint`, `npm run typecheck` and `npm run check:skills` also run from the root and cover every package. The
built CLI is `packages/dev/dist/cli.js`.

## License

[MIT](LICENSE)
