import { describe, expect, it } from 'vitest';
import { createDartReader } from '@maestrokit/core/code/dart-reader.js';

// Dart reader · BR3 (directives), BR4 (public top-level declarations).
interface Facts {
  exports: { name: string; kind: string; from?: string }[];
  imports: { specifier: string; names: string[] }[];
}

/** Facts without `resolved` (filled by the map), in a stable order; names inside an import sorted. */
function read(file: string, text: string): Facts {
  const facts = createDartReader().read(file, text);
  const exports = facts.exports
    .map((e) => (e.from === undefined ? { name: e.name, kind: e.kind } : { name: e.name, kind: e.kind, from: e.from }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const imports = facts.imports
    .map((i) => ({ specifier: i.specifier, names: [...i.names].sort() }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return { exports, imports };
}
const sortFacts = <T>(list: T[]): T[] => [...list].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
const names = (f: Facts, kind: string): string[] => f.exports.filter((e) => e.kind === kind).map((e) => e.name).sort();

describe('createDartReader — identity', () => {
  it('AC4 (BR1): id is dart-regex and it reads only .dart files', () => {
    const reader = createDartReader();
    expect(reader.id).toBe('dart-regex');
    expect([...reader.extensions]).toEqual(['.dart']);
  });

  // Changed for git-required init (TEST-DISPUTE D1): no stack profile, so the default covers bin/ too.
  it('AC4 (BR2): default globs are lib/**/*.dart, bin/**/*.dart and test/**/*.dart', () => {
    expect([...(createDartReader().defaultGlobs ?? [])].sort()).toEqual(['bin/**/*.dart', 'lib/**/*.dart', 'test/**/*.dart']);
  });
});

// AC1 directive fixture: show / hide / as / deferred, a multi-line import, export show + bare export, part, part of, library.
const DIRECTIVES = `// A comment: import 'package:ignored/in_line_comment.dart';
/* A block comment:
import 'package:ignored/in_block_comment.dart';
export 'package:ignored/exported_in_comment.dart';
*/
/// Doc comment: import 'package:ignored/in_doc_comment.dart';
library my_app.home;

import 'dart:async';
import "package:flutter/material.dart" show StatelessWidget, Widget;
import 'package:my_app/src/counter/counter_service.dart' hide CounterService;
import 'package:collection/collection.dart' as collection;
import 'package:my_app/src/heavy.dart' deferred as heavy;
import 'package:my_app/src/theme.dart'
    show
        AppTheme,
        darkTheme;
import '../utils/format.dart' as fmt show formatCount;
import 'counter.dart';

export 'src/counter/counter_page.dart' show CounterPage, CounterPageState;
export 'src/models.dart';
export "src/hidden.dart" hide Secret;

part 'home.g.dart';

class Home {}
`;

describe('createDartReader — directives (BR3, AC1)', () => {
  it('AC1: imports with show / hide / as / deferred / multi-line, export URIs and part → the expected import facts', () => {
    const f = read('lib/home.dart', DIRECTIVES);
    expect(f.imports).toEqual(
      sortFacts([
        { specifier: 'dart:async', names: ['*'] },
        { specifier: 'package:flutter/material.dart', names: ['StatelessWidget', 'Widget'] },
        { specifier: 'package:my_app/src/counter/counter_service.dart', names: ['*'] },
        { specifier: 'package:collection/collection.dart', names: ['*'] },
        { specifier: 'package:my_app/src/heavy.dart', names: ['*'] },
        { specifier: 'package:my_app/src/theme.dart', names: ['AppTheme', 'darkTheme'] },
        { specifier: '../utils/format.dart', names: ['formatCount'] },
        { specifier: 'counter.dart', names: ['*'] },
        { specifier: 'src/counter/counter_page.dart', names: ['CounterPage', 'CounterPageState'] },
        { specifier: 'src/models.dart', names: ['*'] },
        { specifier: 'src/hidden.dart', names: ['*'] },
        { specifier: 'home.g.dart', names: ['*'] },
      ]),
    );
  });

  it('AC1: export show → one reexport per shown name; bare export and export hide → one * reexport; plus the declared class', () => {
    const f = read('lib/home.dart', DIRECTIVES);
    expect(f.exports).toEqual(
      sortFacts([
        { name: 'CounterPage', kind: 'reexport', from: 'src/counter/counter_page.dart' },
        { name: 'CounterPageState', kind: 'reexport', from: 'src/counter/counter_page.dart' },
        { name: '*', kind: 'reexport', from: 'src/models.dart' },
        { name: '*', kind: 'reexport', from: 'src/hidden.dart' },
        { name: 'Home', kind: 'type' },
      ]),
    );
  });

  it('AC1: directives inside comments are ignored', () => {
    const f = read('lib/home.dart', DIRECTIVES);
    const all = [...f.imports.map((i) => i.specifier), ...f.exports.map((e) => e.from ?? '')];
    expect(all.filter((s) => s.includes('ignored'))).toEqual([]);
  });

  it('AC1 (BR3): a `part of` file and a `library` directive give no facts', () => {
    expect(read('lib/home.g.dart', "part of 'home.dart';\n")).toEqual({ exports: [], imports: [] });
    expect(read('lib/old_part.dart', 'part of my_app.home;\n')).toEqual({ exports: [], imports: [] });
    expect(read('lib/lib.dart', 'library;\n')).toEqual({ exports: [], imports: [] });
    expect(read('lib/named.dart', 'library my_app.named;\n')).toEqual({ exports: [], imports: [] });
  });

  it('AC1 (BR3): a `part of` file still reports its own public declarations', () => {
    const f = read('lib/home.g.dart', "part of 'home.dart';\n\nclass HomeState {}\n");
    expect(f).toEqual({ exports: [{ name: 'HomeState', kind: 'type' }], imports: [] });
  });

  it('AC1 (BR3): an export spread over several lines with a multi-line show list', () => {
    const f = read('lib/barrel.dart', "export\n    'src/a.dart'\n    show\n        Alpha,\n        Beta;\n");
    expect(f.exports).toEqual(
      sortFacts([
        { name: 'Alpha', kind: 'reexport', from: 'src/a.dart' },
        { name: 'Beta', kind: 'reexport', from: 'src/a.dart' },
      ]),
    );
    expect(f.imports).toEqual([{ specifier: 'src/a.dart', names: ['Alpha', 'Beta'] }]);
  });

  it('AC1 (gate 1 Q2): a conditional import keeps only the main URI', () => {
    const f = read('lib/platform.dart', "import 'src/stub.dart'\n    if (dart.library.io) 'src/io.dart'\n    if (dart.library.js_interop) 'src/web.dart';\n");
    expect(f.imports).toEqual([{ specifier: 'src/stub.dart', names: ['*'] }]);
  });

  it('AC1 (BR3): CRLF line endings read the same', () => {
    const lf = read('lib/home.dart', DIRECTIVES);
    const crlf = read('lib/home.dart', DIRECTIVES.replace(/\n/g, '\r\n'));
    expect(crlf).toEqual(lf);
  });
});

// AC2 declaration fixture: every kind, private names, members, a function body with class text in strings,
// annotations, `final a = 1, b = 2;`, generics, named-parameter braces, getter + setter pair.
const DECLARATIONS = String.raw`import 'package:flutter/material.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

part 'declarations.g.dart';

/// Doc comment: class NotInDocComment {}
// class NotInLineComment {}
/* outer /* nested: class NotInNestedComment {} */ still comment: void notInComment() {} */

@immutable
class CounterPage extends StatefulWidget {
  const CounterPage({super.key, required this.title});

  final String title;
  static const int maxCount = 99;

  void increment() {}

  @override
  State<CounterPage> createState() => _CounterPageState();
}

class _CounterPageState extends State<CounterPage> {
  int _counter = 0;

  @override
  Widget build(BuildContext context) => Text('$_counter');
}

abstract class Repository<T> {
  Future<T> load();
}

sealed class CounterEvent {}

final class Incremented extends CounterEvent {}

base class BaseService {}

interface class Clock {
  DateTime now() => DateTime.now();
}

abstract interface class Logger {
  void log(String message);
}

mixin class Mixable {}

abstract base mixin class Tricky {}

mixin Loggable on Object {
  void logIt(String m) {}
}

enum CounterMode {
  up,
  down;

  String get label => name;
}

enum _Hidden { a, b }

extension CounterX on int {
  int get doubled => this * 2;
}

extension on String {
  bool get isBlank => trim().isEmpty;
}

extension type CounterId(int value) implements Object {
  bool get isZero => value == 0;
}

typedef Reducer<S> = S Function(S state, CounterEvent event);

typedef _PrivateAlias = Map<String, int>;

@Riverpod(keepAlive: true)
int counter(Ref ref) => 0;

@riverpod
Future<List<String>> fetchItems(Ref ref) async {
  final multi = '''
class NotAClass {}
void notAFunction() {}
final notAVariable = 1;
''';
  const raw = r'class RawNotAClass {} typedef RawNot = int;';
  const doubleQuoted = """
mixin NotAMixin {}
""";
  void localHelper() {}
  final localValue = 3;
  return [multi, raw, doubleQuoted];
}

List<T> pick<T>(List<T> items, {int count = 1}) => items.take(count).toList();

void configure({int retries = 0, String mode = 'fast'}) {}

Map<String, List<int>> buildIndex() {
  return <String, List<int>>{};
}

Stream<int> ticks() async* {
  yield 1;
}

Widget? maybeWidget() => null;

String greet(String name) => 'Hello, $name; class Fake {}';

void _privateHelper() {}

void main() => runApp(const CounterPage(title: 'x'));

int _count = 0;

int get count => _count;

set count(int value) {
  _count = value;
}

final a = 1, b = 2;
const String appTitle = 'Counter', _secret = 'x';
var counterLabel = 'Count: ${'$'}{a + b}';
late final DateTime startedAt;
int? maybeCount;
final Map<String, int> scores = {'a': 1, 'b': 2};
List<int> values = [1, 2, 3];
final _private = 3;
`;

const EXPECTED_TYPES = [
  'BaseService',
  'Clock',
  'CounterEvent',
  'CounterId',
  'CounterMode',
  'CounterPage',
  'CounterX',
  'Incremented',
  'Loggable',
  'Logger',
  'Mixable',
  'Reducer',
  'Repository',
  'Tricky',
].sort();

const EXPECTED_VALUES = [
  'a',
  'appTitle',
  'b',
  'buildIndex',
  'configure',
  'count',
  'counter',
  'counterLabel',
  'fetchItems',
  'greet',
  'main',
  'maybeCount',
  'maybeWidget',
  'pick',
  'scores',
  'startedAt',
  'ticks',
  'values',
].sort();

describe('createDartReader — declarations (BR4, AC2)', () => {
  it('AC2: exactly the expected exports (every kind, no private, member, local or string name)', () => {
    const f = read('lib/declarations.dart', DECLARATIONS);
    const expected = sortFacts([
      ...EXPECTED_TYPES.map((name) => ({ name, kind: 'type' })),
      ...EXPECTED_VALUES.map((name) => ({ name, kind: 'value' })),
    ]);
    expect(f.exports).toEqual(expected);
  });

  it('AC2: class, mixin, enum, named extension, extension type and typedef → kind type', () => {
    expect(names(read('lib/declarations.dart', DECLARATIONS), 'type')).toEqual(EXPECTED_TYPES);
  });

  it('AC2: functions, getter/setter and variables → kind value', () => {
    expect(names(read('lib/declarations.dart', DECLARATIONS), 'value')).toEqual(EXPECTED_VALUES);
  });

  it('AC2: a getter + setter pair is one export', () => {
    const f = read('lib/declarations.dart', DECLARATIONS);
    expect(f.exports.filter((e) => e.name === 'count')).toEqual([{ name: 'count', kind: 'value' }]);
  });

  it('AC2: `final a = 1, b = 2;` gives both names; a private declarator in a list is skipped', () => {
    const f = read('lib/vars.dart', "final a = 1, b = 2;\nconst String appTitle = 'Counter', _secret = 'x';\n");
    expect(f.exports).toEqual(sortFacts(['a', 'b', 'appTitle'].map((name) => ({ name, kind: 'value' }))));
  });

  it('AC2: generic functions and named-parameter braces are functions, not bodies or variables', () => {
    const f = read(
      'lib/fns.dart',
      "List<T> pick<T>(List<T> items, {int count = 1}) => items.take(count).toList();\nvoid configure({int retries = 0, String mode = 'fast'}) {}\nfinal after = 1;\n",
    );
    expect(f.exports).toEqual(sortFacts(['pick', 'configure', 'after'].map((name) => ({ name, kind: 'value' }))));
  });

  it('AC2: names in strings inside a function body never count (triple-quoted, raw, interpolated)', () => {
    const f = read('lib/declarations.dart', DECLARATIONS);
    const all = f.exports.map((e) => e.name);
    for (const n of ['NotAClass', 'notAFunction', 'notAVariable', 'RawNotAClass', 'RawNot', 'NotAMixin', 'Fake', 'localHelper', 'localValue', 'multi', 'raw']) {
      expect(all, n).not.toContain(n);
    }
  });

  it('AC2: members of classes, enums, mixins and extensions never count', () => {
    const f = read('lib/declarations.dart', DECLARATIONS);
    const all = f.exports.map((e) => e.name);
    for (const n of ['title', 'maxCount', 'increment', 'createState', 'build', 'load', 'now', 'log', 'logIt', 'up', 'down', 'label', 'doubled', 'isBlank', 'isZero', 'value']) {
      expect(all, n).not.toContain(n);
    }
  });

  it('AC2: names in comments (incl. nested block comments) never count', () => {
    const f = read('lib/declarations.dart', DECLARATIONS);
    const all = f.exports.map((e) => e.name);
    for (const n of ['NotInDocComment', 'NotInLineComment', 'NotInNestedComment', 'notInComment']) expect(all, n).not.toContain(n);
  });

  it('AC2: annotations are skipped (@immutable, @Riverpod(...), @riverpod) — the declaration after them counts', () => {
    const f = read('lib/ann.dart', "@immutable\nclass A {}\n\n@Riverpod(keepAlive: true, dependencies: [a, b])\nint counter(Ref ref) => 0;\n\n@riverpod\nString name(Ref ref) => 'x';\n");
    expect(f.exports).toEqual(sortFacts([{ name: 'A', kind: 'type' }, { name: 'counter', kind: 'value' }, { name: 'name', kind: 'value' }]));
  });

  it('AC2: an empty file and a comments-only file → no facts', () => {
    expect(read('lib/empty.dart', '')).toEqual({ exports: [], imports: [] });
    expect(read('lib/c.dart', '// nothing\n/* here */\n')).toEqual({ exports: [], imports: [] });
  });

  it('AC2 (BR4): a declaration after an unbalanced string in a comment is still read', () => {
    const f = read('lib/q.dart', "// don't stop here\nclass AfterApostrophe {}\n");
    expect(f.exports).toEqual([{ name: 'AfterApostrophe', kind: 'type' }]);
  });
});

// Step 5 round 1 findings (test-report §Verify): annotations with type arguments or deeper nesting, and a leading BOM.
describe('createDartReader — verify round 1 regressions', () => {
  it('F1 (BR4, AC2): a generic annotation with nested arguments is skipped (go_router_builder)', () => {
    const f = read(
      'lib/routes.dart',
      "@TypedGoRoute<HomeRoute>(path: '/', routes: [TypedGoRoute<DetailRoute>(path: 'detail')])\nclass HomeRoute extends GoRouteData {}\n",
    );
    expect(f.exports).toEqual([{ name: 'HomeRoute', kind: 'type' }]);
  });

  it('F1 (BR4, AC2): an annotation with arguments nested three levels deep is skipped', () => {
    const f = read('lib/user.dart', '@JsonSerializable(converters: [A(B())])\nclass User {}\n');
    expect(f.exports).toEqual([{ name: 'User', kind: 'type' }]);
  });

  it('F2 (BR3, AC1): a file starting with a UTF-8 BOM keeps its first directive', () => {
    const f = read('lib/a.dart', "﻿import 'b.dart';\nclass A {}\n");
    expect(f.imports).toEqual([{ specifier: 'b.dart', names: ['*'] }]);
  });
});
