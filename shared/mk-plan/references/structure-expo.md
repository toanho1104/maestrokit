# structure.md template — Expo (Expo Router)

Use for an empty Expo project, or as the tool standard for new code (D231). Copy the rows into `.maestrokit/knowledge/structure.md` after the developer approves them at gate ②; adapt the naming row to what the project already uses.

| Kind of file | Folder | Naming |
|---|---|---|
| route (every file is a route) | `src/app/` (`_layout.tsx`, `(group)/`, `[id].tsx`, `+not-found.tsx`) | kebab-case |
| screen body rendered by a route | `src/features/<feature>/screens/` | `<name>-screen.tsx` |
| component used by one feature | `src/features/<feature>/components/` | kebab-case |
| hook / data access of one feature | `src/features/<feature>/hooks/`, `api.ts` | `use-<name>.ts` |
| feature client state, schemas | `src/features/<feature>/store.ts`, `schema.ts` | — |
| component used by 2+ features | `src/components/` | kebab-case |
| hook used by 2+ features | `src/hooks/` | `use-<name>.ts` |
| API client, storage wrappers | `src/lib/` | — |
| design tokens | `src/theme/` | — |
| translations | `src/i18n/` | — |
| pure helpers | `src/utils/` | — |
| tests | next to the code | `<name>.test.ts(x)` (or `__tests__/` if the project uses it) |
| config | root (`app.config.ts`, `eas.json`, `tsconfig.json`) | — |

Rules: routes only in `src/app/` (no logic) · screens compose UI and call hooks, no direct API calls · shared only when used by 2+ features · path alias `@/` → `src/` · a file that fits no row → ask, never invent a folder.
