# Minimal detection fixtures (BR4)

Owned by QA. Tests copy a fixture into a temp directory and run `git init` there; fixtures never contain `.git` and are never published.

| Fixture | Case |
|---|---|
| `bare/` | React Native without `expo` (no `ios/Podfile`: bare = RN without expo, D211) |
| `expo/` | React Native + `expo` + `expo-router` |
| `node-only/` | Node project without React Native |
| `rn-no-source/` | `react-native` declared, no `.ts/.tsx/.js/.jsx` outside `ios/`, `android/` and dot-folders |
| `no-manifest/` | no `package.json` |
