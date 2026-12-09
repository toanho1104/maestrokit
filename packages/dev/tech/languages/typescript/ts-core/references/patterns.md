# ts-core patterns

## Discriminated union + exhaustive switch (TS-04)
```ts
type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; data: T };

function render<T>(s: LoadState<T>) {
  switch (s.status) {
    case 'loading': return 'spinner';
    case 'error':   return s.error.message;
    case 'ready':   return s.data;
    default: {
      const unreachable: never = s; // compile error if a case is added and not handled
      throw new Error(`Unhandled state: ${JSON.stringify(unreachable)}`);
    }
  }
}
```

## Narrowing `unknown` (TS-02)
```ts
function isUser(v: unknown): v is User {
  return typeof v === 'object' && v !== null && 'id' in v && typeof (v as { id: unknown }).id === 'string';
}
```
If the project uses zod: `const user = UserSchema.parse(json)` at the boundary (TS-07).

## `satisfies` for config objects
Use it to check a literal against a type while keeping its narrow inferred type:
```ts
const routes = { home: '/', profile: '/profile' } satisfies Record<string, string>;
```

## Rethrow with cause (TS-06)
```ts
try { await save(); } catch (e) { throw new Error('Saving profile failed', { cause: e }); }
```
