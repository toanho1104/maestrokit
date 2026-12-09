# fixtures/legacy

Stack profiles (`stack.yaml`) as older maestrokit installs (with a stack profile) copied them to `.maestrokit/stack.yaml`.
The package no longer ships stack profiles; tests use these copies to build an old install (`update` from it)
and to check that `verify`, `map` and the Dart reader ignore a leftover `.maestrokit/stack.yaml`.
Never modified by tests.
