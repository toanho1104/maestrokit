# structure.md template — React Native (bare, React Navigation)

Use for an empty bare React Native project, or as the tool standard for new code (D231). Copy the rows into `.maestrokit/knowledge/structure.md` after the developer approves them at gate ②; adapt the naming row to what the project already uses.

| Kind of file | Folder | Naming |
|---|---|---|
| navigators, linking, param list types | `src/navigation/` | `RootNavigator.tsx`, `types.ts` |
| screen | `src/features/<feature>/screens/` | `<Name>Screen.tsx` |
| component used by one feature | `src/features/<feature>/components/` | PascalCase |
| hook / data access of one feature | `src/features/<feature>/hooks/`, `api.ts` | `use<Name>.ts` |
| feature client state, schemas | `src/features/<feature>/store.ts`, `schema.ts` | — |
| component used by 2+ features | `src/components/` | PascalCase |
| hook used by 2+ features | `src/hooks/` | `use<Name>.ts` |
| API client, storage wrappers | `src/lib/` | — |
| design tokens | `src/theme/` | — |
| translations | `src/i18n/` | — |
| pure helpers | `src/utils/` | — |
| tests | next to the code | `<Name>.test.ts(x)` (or `__tests__/` if the project uses it) |
| native code | `ios/`, `android/` | platform conventions |
| entry, config | root (`App.tsx`, `index.js`, `tsconfig.json`) | — |

Rules: screens compose UI and call hooks, no direct API calls · route param types in `src/navigation/types.ts` · shared only when used by 2+ features · path alias `@/` → `src/` · a file that fits no row → ask, never invent a folder.
