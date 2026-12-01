# structure.md template — Flutter app

Use for an empty Flutter app, or as the tool standard for new code (D231). A light feature-first layout inspired by the UI layer / data layer split of the Flutter app architecture guide (the guide itself does not prescribe folders). Copy the rows into `.maestrokit/knowledge/structure.md` after the developer approves them at gate ②; adapt the naming row to what the project already uses.

| Kind of file | Folder | Naming |
|---|---|---|
| app entry, app widget | `lib/main.dart`, `lib/app.dart` | — |
| routes (router config) | `lib/router/` (or `lib/app_router.dart`) | snake_case |
| screen of a feature | `lib/features/<feature>/presentation/` | `<name>_screen.dart` |
| widget used by one feature | `lib/features/<feature>/presentation/widgets/` | snake_case |
| state of a feature (provider, notifier, bloc, cubit) | `lib/features/<feature>/application/` | `<name>_controller.dart` / `<name>_bloc.dart` |
| repository, API calls, DTOs of a feature | `lib/features/<feature>/data/` | `<name>_repository.dart` |
| models of a feature | `lib/features/<feature>/domain/` | snake_case |
| widget used by 2+ features | `lib/core/widgets/` | snake_case |
| API client, storage wrappers, env | `lib/core/` (`network/`, `storage/`) | — |
| theme, tokens | `lib/core/theme/` | — |
| translations | `lib/l10n/` (`.arb`) | — |
| pure helpers, extensions | `lib/core/utils/` | snake_case |
| tests | `test/` mirroring `lib/` | `<name>_test.dart` |
| config | root (`pubspec.yaml`, `analysis_options.yaml`, `l10n.yaml`) | — |

Rules: screens compose widgets and read state; no API calls in widgets · a feature does not import another feature's `data/` or `application/` directly — shared code moves to `lib/core/` · shared only when used by 2+ features · imports follow dart-core DC-06 · a file that fits no row → ask, never invent a folder.
