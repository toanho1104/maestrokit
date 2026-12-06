---
name: flutter-testing
description: How to write Flutter tests with flutter_test (widget and unit tests, finders, pumping, async, fakes and overrides, traceability). Used by mk-tester to write and check tests; the main agent reads it to understand them.
kind: core
tier: 2
version: 1.2.0
detect:
  - { manifest: pubspec.yaml, sdk: flutter }
frameworks: [flutter]
ecosystem: pub
libraries: [flutter_test]
inspired_by: ["Flutter testing documentation (docs.flutter.dev, CC BY 4.0)"]
---

# flutter-testing

**Project first.** Use the project's test helpers (a `pumpApp` wrapper, providers, fakes, `mocktail` or `mockito` — whichever is installed). Tests live in `test/` mirroring `lib/`, files end in `_test.dart`; run them with `flutter test` (one file: `flutter test test/path/x_test.dart`).

## Rules
- **FT-01 Test behavior, not internals.** Find what the user sees and act like the user. Do not assert private fields, provider internals or method calls on the widget.
- **FT-02 Finder priority.**
  1. `find.text` / `find.textContaining` for visible text;
  2. `find.bySemanticsLabel` for icons and images;
  3. `find.byKey(const Key('…'))` only when the project already uses test keys;
  4. `find.byType` for a widget kind (not for private widgets).
- **FT-03 Pump correctly.**
  - `await tester.pumpWidget(...)` wraps the widget in the app's `MaterialApp`, theme, localizations and providers (use the project's helper).
  - After an action: `await tester.pump()` for one frame; `await tester.pumpAndSettle()` only when animations must finish (it times out on endless animations such as a spinner).
  - Act like the user: `await tester.tap(finder)`, `await tester.enterText(finder, 'x')`, `await tester.drag(...)`.
- **FT-04 Async and time.** Futures in widgets complete during `pump`; for timers and debounce use `tester.pump(const Duration(...))`. Unit tests of async code `await` the call; no `sleep`.
- **FT-05 No real I/O.**
  - Replace the network and storage with fakes: Riverpod `ProviderScope(overrides: [...])`, a fake repository passed to the bloc, or a `mocktail` mock when installed.
  - No real HTTP, platform channels or secure storage in tests (`TestWidgetsFlutterBinding` has none); fake the wrapper class.
- **FT-06 One behavior per test, named after the AC.** `testWidgets('AC3: shows an error when the email is empty', ...)`; group by screen or unit with `group`.
- **FT-07 States are tested.** Loading, empty, error and success each get a test where the screen loads data.
- **FT-08 Goldens only when the project has them.** Do not add golden tests or new dev dependencies without approval at gate ②.
- **FT-09 Never weaken a test** to make it pass: no deleting expectations, no `skip:`. A test you believe is wrong is reported as `TEST-DISPUTE` (mk-rules R4).

## Traceability
Each test name starts with its AC id; the test report maps AC → test file → test name → pass/fail.

## Quick checks
- [ ] Every AC has at least one test named after it
- [ ] Widgets are pumped inside the app's wrappers and providers
- [ ] No real network, storage or platform channel
- [ ] No `pumpAndSettle` on screens with endless animations
- [ ] Code with iOS / Android branches has a test per branch (`debugDefaultTargetPlatformOverride`, reset after the test)
- [ ] No `skip:` and no `// ignore:` in tests
- [ ] `flutter test` passes for the new files
