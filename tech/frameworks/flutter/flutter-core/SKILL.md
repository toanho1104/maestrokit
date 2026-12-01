---
name: flutter-core
description: Core Flutter 3 rules for app code (widgets, state, lists, theming, screen states, navigation, security, accessibility, platforms). Project conventions win; these are defaults.
kind: core
tier: 2
version: 1.0.0
frameworks: [flutter]
inspired_by: ["Flutter documentation (docs.flutter.dev, CC BY 4.0): performance best practices, state management, app architecture guide, accessibility"]
---

# flutter-core

**Project first.** `.maestrokit/knowledge/structure.md`, the project's state management, router, theme and existing widgets win. If the project has none yet, the choice is asked at gate ② (`## Common choices`).

## Rules
- **FC-01 Small widgets.** Split a `build` that grows past one screen into private widget classes, not methods that return widgets (classes get their own rebuild scope and `const`).
- **FC-02 `const` everywhere it is allowed.** `const` constructors and instances let Flutter skip rebuilds.
- **FC-03 `build` is pure.** No network, disk, heavy computation or object creation that must survive rebuilds in `build`; it can run every frame. Start work in `initState`, a provider/bloc, or the data layer.
- **FC-04 State in one place.**
  - Local UI state (a toggle, a text field) → `StatefulWidget`.
  - Shared or async state → the project's state library (Riverpod, bloc, provider — whatever is installed).
  - Widgets do not call the API client directly; they read state and call actions.
- **FC-05 Dispose.** Every `TextEditingController`, `AnimationController`, `FocusNode`, `ScrollController` and stream subscription created in a `State` is disposed in `dispose()`.
- **FC-06 Long lists are lazy.** For long or unknown-length data use `ListView.builder` / `GridView.builder` / slivers, never `Column` + `map` inside a `SingleChildScrollView`. Items of dynamic lists get a stable `Key` (`ValueKey(id)`).
- **FC-07 Theme only.** Colors, text styles, spacing and radii come from `Theme.of(context)` (`colorScheme`, `textTheme`) or the project's tokens. No hard-coded `Color(0x…)`, font sizes or magic paddings.
- **FC-08 Screen states.**
  - Loading ≠ empty ≠ error; each has its own UI.
  - When a refresh fails, keep the old data and show a non-blocking error with retry.
  - While submitting, disable the action and keep the user's input if it fails.
- **FC-09 Layout and platforms.**
  - Respect the safe area (`SafeArea` or the scaffold) and the keyboard (`resizeToAvoidBottomInset`, scrollable forms).
  - Handle iOS/Android differences with `Theme.of(context).platform` or adaptive widgets, not by guessing.
  - Avoid `MediaQuery.of(context).size` rebuild storms: use `MediaQuery.sizeOf(context)`.
- **FC-10 Navigation.** Use the project's router (`go_router`, `auto_route` or `Navigator`); define routes in one place; pass ids, not whole objects, in route parameters.
- **FC-11 (safety) Security.**
  - Tokens and secrets go only in secure storage (`flutter_secure_storage` or the project's wrapper), never in `shared_preferences`, plain files, logs or analytics.
  - No secrets in `--dart-define` values that ship in the app.
- **FC-12 Accessibility.**
  - Icon-only buttons have a `tooltip` or `Semantics(label: …)`; images have `semanticLabel` or are excluded.
  - Tap targets are at least 48×48 dp; text scales with the system font size (no fixed-height text boxes).
- **FC-13 (safety) Native and release.** Do not edit `android/` / `ios/` build files or add plugins with native code unless the approved task says so. Never run `flutter build`, signing or store uploads (mk-rules R6).

## Common choices
Used by `mk-plan` §Library choices: an installed library for the problem always wins; otherwise offer the recommendation at gate ②.
| Problem | Recommended when none installed | No library is fine when |
|---|---|---|
| State management (shared / async state) | `flutter_riverpod` (reuse `flutter_bloc` or `provider` if installed) | one screen's local state → `StatefulWidget` |
| Forms + validation | built-in `Form` + `TextFormField` validators (`reactive_forms` for many rules or dynamic forms) | always — the built-in form covers most screens |
| Server data / API calls | `dio` (`http` if installed) | one simple GET → `dart:io` `HttpClient` |
| Local storage (non-sensitive) | `shared_preferences` | — |
| Secrets, tokens | `flutter_secure_storage` | never (FC-11) |
| Navigation | `go_router` | 2–3 screens, no deep links → `Navigator` |

## Quick checks before handoff
- [ ] No widget-returning helper methods where a widget class fits; `const` where allowed
- [ ] No work in `build`; controllers and subscriptions disposed
- [ ] Long lists use `.builder`; dynamic items have keys
- [ ] No hard-coded colors or sizes; theme or tokens only
- [ ] Loading, empty and error states handled where data loads
- [ ] No token or secret outside secure storage; nothing sensitive logged
- [ ] Icon buttons have tooltips or semantics labels
