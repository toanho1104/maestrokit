# Common choices
Used by `mk-plan` §Library choices: an installed library for the problem always wins; otherwise offer the recommendation at gate ② (the vibe foundation part and any spec that adds a library offer it under "Needs your permission").
| Problem | Recommended when none installed | No library is fine when |
|---|---|---|
| State management (shared / async state) | `flutter_riverpod` (reuse `flutter_bloc` or `provider` if installed) | one screen's local state → `StatefulWidget` |
| Forms + validation | built-in `Form` + `TextFormField` validators (`reactive_forms` for many rules or dynamic forms) | always — the built-in form covers most screens |
| Server data / API calls | `dio` (`http` if installed) | one simple GET → `dart:io` `HttpClient` |
| Local storage (non-sensitive) | `shared_preferences` | — |
| Secrets, tokens | `flutter_secure_storage` | never (FC-11) |
| Navigation | `go_router` | 2–3 screens, no deep links → `Navigator` |
