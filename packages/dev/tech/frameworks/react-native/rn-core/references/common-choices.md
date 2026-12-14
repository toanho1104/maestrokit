# Common choices
Used by `mk-plan` §Library choices: an installed library for the problem always wins; otherwise offer the recommendation at gate ② (the vibe foundation part and any spec that adds a library offer it under "Needs your permission").
| Problem | Recommended when none installed | No library is fine when |
|---|---|---|
| Forms + validation | `react-hook-form` + `zod` | 1–2 fields, no validation rules |
| Server data / API calls | `@tanstack/react-query` + `fetch` (`axios` if installed) | one request, no cache or refetch |
| Global client state | `zustand` (`redux` / RTK if installed) | 1–2 values → React context |
| Local storage (not secret) | `@react-native-async-storage/async-storage` (`react-native-mmkv` with dev builds, when speed matters) | — |
| Secrets, tokens | Expo `expo-secure-store` · bare `react-native-keychain` | never (RN-08) |
| Navigation | Expo `expo-router` · bare `@react-navigation/native` | usually already installed |
