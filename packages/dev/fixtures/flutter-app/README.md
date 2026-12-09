# fixtures/flutter-app

A small Flutter 3 / Dart 3 app for the Dart code reader (spec 2026-12-01-dart-reader). Never modified by tests: they copy it into a temp dir.

- `lib/src/counter/counter_page.dart` defines `CounterPage` and `CounterPageArgs`.
- `lib/counter.dart` is a barrel: `export 'src/counter/counter_page.dart';`.
- `lib/main.dart` imports `CounterPage` through the barrel (`package:my_app/counter.dart`).
- `test/counter_page_test.dart` imports it directly with `show CounterPage`.
- `lib/src/routes.dart` imports only `CounterPageArgs` (not an importer of `CounterPage`).
- `lib/src/settings/settings_page.dart` imports only the theme (relative `../theme.dart`).
- No `.maestrokit/stack.yaml` and no `package.json`: tests add the stack profile when needed.
