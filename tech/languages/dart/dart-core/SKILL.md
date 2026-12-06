---
name: dart-core
description: Core Dart 3 rules for Flutter app code (null safety, types, async, immutability, naming, imports, errors, analyzer). Project conventions win; these are defaults.
kind: core
tier: 2
version: 1.1.0
detect:
  - { files: [.dart], min_share: 10 }
language: dart
inspired_by: ["Effective Dart (dart.dev, CC BY 4.0)", "Dart language docs (dart.dev, CC BY 4.0)"]
---

# dart-core

**Project first.** `analysis_options.yaml`, `.maestrokit/knowledge/structure.md` and the existing code patterns win. These rules fill the gaps.

## Rules
- **DC-01 Sound null safety.**
  - No `!` unless the value was checked just before or the API guarantees it; prefer `?.`, `??`, early return, or a local `final` that Dart can promote.
  - Never use `late` only to silence the analyzer; `late` is for values set before first use (e.g. `initState`).
- **DC-02 Types at boundaries.**
  - Public functions, fields and return types have explicit types.
  - No `dynamic` except for decoded JSON, which is turned into a typed model at once (`fromJson`).
  - Prefer `final` locals; use `var` only when the type is obvious from the right side.
- **DC-03 Async.**
  - Every `Future` is awaited or passed to `unawaited(...)` on purpose; no fire-and-forget by accident.
  - After an `await` in a widget, check `if (!context.mounted) return;` (or `mounted` in a `State`) before using `BuildContext`.
  - Streams opened by a class are cancelled by that class.
- **DC-04 Immutability.**
  - Models are immutable: `final` fields, `const` constructors where possible, changes through `copyWith`.
  - Never mutate a list or map that another widget or provider also holds; build a new one.
  - Value equality: use the project's approach (`==`/`hashCode`, `equatable`, `freezed`) — do not mix.
- **DC-05 Naming (Effective Dart).** `UpperCamelCase` types and extensions, `lowerCamelCase` members and constants, `snake_case` files and folders, `_` prefix = library-private. Booleans read as questions (`isLoading`, `hasError`).
- **DC-06 Imports.**
  - Follow the project's style and lints (`prefer_relative_imports` or `always_use_package_imports`); without one, Effective Dart's default: relative imports inside `lib/`, `package:<app>/…` from `test/`.
  - Never a relative import that climbs out of `lib/`; never mix both styles for the same file.
  - Do not import another feature's private files; go through what it exposes.
  - Remove unused imports.
- **DC-07 Errors.**
  - Throw `Exception` subclasses for expected failures and catch them where the UI can show them; never catch `Error` (bugs) to hide it.
  - No empty `catch`; log or rethrow. `on SomeException catch (e)` over a bare `catch`.
- **DC-08 Patterns and records (Dart 3).** Use `switch` expressions and sealed classes for closed sets of states, so the analyzer checks every case. Records for small multi-value returns inside a feature, not as public API.
- **DC-09 Analyzer clean.** `flutter analyze` reports nothing new. Never add `// ignore:` or relax `analysis_options.yaml` to pass.
- **DC-10 (safety) No secrets in code.** No API keys or tokens in Dart source, `--dart-define` defaults or logs.

## Quick checks before handoff
- [ ] No unchecked `!`, no `late` used to silence the analyzer
- [ ] No `dynamic` beyond JSON decoding
- [ ] Every `Future` awaited or `unawaited`; `context.mounted` checked after `await`
- [ ] Models immutable, `copyWith` for changes
- [ ] `flutter analyze` clean for the changed files, no new `// ignore:`
