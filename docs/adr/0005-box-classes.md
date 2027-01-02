# ADR-0005 — Box classes: a transient fluent layer over the unboxed encoding

Date: 2026-08-05. Status: accepted.

## Context

ADR-0001 commits this library to the unboxed encoding: a `Just<T>` _is_ the
`T`, a `Failure` _is_ the `Error`, no wrapper object is ever allocated, and
two guarantees fall out — a Maybe cannot nest, and a Success can never be an
Error. Everything stored, passed, or returned in a consumer's code is a
plain value.

The cost of that commitment is syntax. A chain of combinators reads
inside-out unless routed through `pipe` (ADR-0004), and `pipe`'s shape —
value first, steps trailing — is the functional idiom. Consumers who prefer
method chaining had no way to write `x.map(f).orElse(d)` without this
library allocating a wrapper, which is exactly what ADR-0001 forbids.

This ADR records the resolution of that tension: a **Box** — a class-based,
fluent layer over the existing combinators — and, more importantly, its
boundaries. A boxed chain class looks like a contradiction of ADR-0001. It
is admissible only because of how far it is _not_ allowed to travel, and
because the checker, not the documentation, is what stops it.

The layer was designed across eleven tickets of the
[chain-classes wayfinding map](https://github.com/lhellemons/ground-types/issues/36);
each decision's full reasoning lives in its ticket. This ADR is the record
of the outcome.

## Decision

### The Box is a transient chain builder

A **Box** is an object that holds one value (or one function) so that
chaining methods can be called on it. You enter through a static factory,
chain, and leave through a terminal. The boxed form exists _between_ a
factory call and a terminal call, and nowhere else:

- never stored in a field,
- never a parameter or return type of consumer code,
- never held across an `await`.

ADR-0001's encoding stays true of everything actually stored or passed — a
Box is fluent syntax over the unboxed value it holds, the OO cousin of
`pipe()`. The functional API is not deprecated, moved, or reshaped by this
layer; the two styles are alternatives, at full parity of capability
(every helper function is reachable in some form as a class member).

### The checker enforces the boundary

The transience rule above would be documentation if `Maybe<T>` could appear
in an annotation. It cannot: **each class is exported as a value binding
only**, with no accompanying class type binding — the class is declared
privately and exported as `export const Maybe = MaybeBox`. Writing
`Maybe<T>` in type position resolves to the _unboxed_ type (see below), so
annotating a field, parameter, or return type with it produces plain
`T | undefined` — the Box object itself has no spellable name to escape
through. The private constructor is load-bearing: it is what closes the
`InstanceType` route.

The one deliberate hatch is `ReturnType<typeof Maybe.from<T>>`, which
does spell the instance type. It is left open by design — it is loud,
greppable, and names its own workaround-ness — and declaration emit
closes the silent version of the leak: a consumer's own `.d.ts` that
would need to name an inferred Box type fails to emit rather than
shipping one. (The error code depends on the compiler: TypeScript 5.9.3
reports TS7056. An export annotated with the hatch emits.)

Each Box subpath exports **one name with both meanings**, beside that
subpath's worded guards (see "What the Box subpaths export"): the class in
value position, the module's unboxed type in type position —

```ts
class MaybeBox<R> {
  /* … */
}
export const Maybe = MaybeBox
export type Maybe<T> = import('./index.js').Maybe<T>
```

— so `const m = Maybe.from(x)` and `let y: Maybe<string>` both mean the
right thing, and the rule a consumer learns is one rule everywhere:
**lowercase is the functional namespace; capitalised is the Box class in
value position and the unboxed type in type position.** This mechanism is
narrow; see the failing-forms table under Consequences.

### Four classes, one shape

`Maybe`, `Result`, `Fn`, and `Call` — one class per module. `Fn` and `Call`
box a function rather than a value, but all four share the same primitive:
private constructor, static factories in, chaining methods, an explicit
terminal out. Each lives at a nested subpath following the `/promise/fake`
precedent — `/maybe/box`, `/result/box`, `/fn/box`, `/call/box` — and each
class is also re-exported from the root, so `import { Maybe, maybe }`
works.

A Box is parameterised by the unboxed type it holds: `MaybeBox<R>` holds an
`R` that is a `Maybe<T>`, `Just<T>`, or `Nothing<T>`; `ResultBox<R>` holds
a `Result`/`Success`/`Failure`; `FnBox<R>`/`CallBox<R>` hold the function
itself. Every chaining method's return type is its functional
counterpart's applied to that held type — which is what makes recovery
tracking free: `.orElse(d)` holds a `Success` and the terminal says so.

The **hard stop is at `Call`**. No boxed `Promise`, no `State` class, no
async variants of `map`/`andThen`, and no Best Effort class (the
2026-12-20 amendment below). Invoking a `Call` hands you the existing
async API, which is already chainable because `AbortablePromise` is already
a class.

### Terminals

Leaving a Box is explicit. All four classes have `unbox()`, returning the
held value (or function); each also has a per-class getter naming what it
holds — `.value`, `.result`, `.fn`, `.call`. `Fn` additionally terminates
by application (`.apply(...args)`), `Call` by invocation
(`.invoke(input)`) — the verbs CONTEXT.md assigns to each.

`unbox` also takes an optional folding callback: `unbox(fn)` applies `fn`
to the held value and returns its result, readmitting on ADR-0004's
inside-out-reading grounds the folding terminal that was first declined —
at the cost that `unbox()` and the getter are no longer interchangeable.
Per ADR-0003, `unbox(undefined)` is an argument, not a zero-arg call, and
is a compile error.

There is no implicit exit. A Box that is built and never terminated — a
dangling Box — is accepted and, by the transience rule, confined to one
function body.

### Member placement: four ordered clauses

Where a helper lands on a class is decided by four clauses, in order:

1. **A way in is a static returning a Box.** `from` (the eponymous
   constructor's name on every class — `Maybe.maybe` would stutter),
   `Maybe.just`, `Maybe.nothing`, `Maybe.fromNullable`, `Result.success`,
   `Result.failure`, `Fn.identity`, `Fn.constant`, the two crossings
   (`Maybe.fromResult`, `Result.fromMaybe`), the fan-in statics
   `Result.collect` and `Result.attempt` (added by the 2026-12-20
   amendment below), and `Result.box` — the way in
   for a `Result` already in hand, a factory's output above all. `box`
   exists on `Result` alone: only Result's encoding can lose an arm on the
   way in (`from`'s `T | E` inference), where `Maybe.from` already takes
   the Maybe exactly and `Fn.from`/`Call.from` take the thing itself — on
   those three, `box` would be a mere alias, against the no-aliases line.
   The domain building blocks gain no Box-returning variants: the gap
   their outputs exposed is the Box's own, and `Result.box` closes it
   where it lives.
2. **Anything transforming a subject in hand is an instance method.**
   `map`, `andThen`, `mapError`, `orElse`, `fallback`, the chaining
   asserts, the side-effect members, `Fn`'s `pipe`/`compose`/`tryCatch`,
   `Call`'s `abortable`/`resultify`.
3. **A guard or assert is _also_ a static taking an unboxed value** — the
   one clause where a static returns a non-Box. `Maybe.isJust(value)`
   narrows a raw `Maybe<T>` exactly as the free function does, because a
   type guard cannot be curried and so cannot fall to the rule below.
4. **Style plumbing gets no member.** `pipe` the free function, `compose`
   the free function, and `curry` have no static form — they _are_ the
   functional style. (`Fn` has instance `pipe`/`compose`, which are
   clause 2: same names, subject in hand.)

Statics reuse the functional name — capital vs lowercase already
distinguishes the namespaces (`Result.success` vs `result.success`).
Instance members **delegate** to the free functions rather than alias
them: each member's signature is restated against the held type, so the
`.test-d.ts` surface pins them against the module's or drift is invisible.

### Relationship to ADR-0003: statics never curry

ADR-0003 gives every config-taking combinator a dual calling shape. The
Box's statics deliberately do not inherit it — not by diverging, but by
**dissolving the question**: no static is the module's free function
re-attached. `Result.map` does not exist (reaching for it is a compile
error), so there is no class member whose currying behaviour could
silently differ from `result.map`'s. The statics that do exist — ways in
and guards — are exactly the members that cannot curry: a factory's
output is the Box, and a type guard's narrowing dies in a deferred form.
The crossings (`Result.fromMaybe`) exist only in applied form for the same
reason.

ADR-0003's arity rule still governs the one optional argument on the
surface: `unbox(undefined)` is an argument, and applies the fold.

The functional side of this effort (the `act`/`if*` helpers below) _is_
curryable per ADR-0003, with one note for the record: their unapplied
forms are deferred-generic on all five — the maybe module's first, on
typechecked evidence that config-bound `T` collapses `pipe` chains under
wide callbacks (`(v: unknown) => void`, i.e. every logger). `maybe/map`
and `maybe/andThen` keep their published config-bound pattern untouched.

### Parity, and where the Box is deliberately stronger

The parity rule started as "every member's return type is its functional
counterpart's" and was amended to **"its counterpart's return type, or a
narrowing of it"** when the Box turned out to be the stronger style in
three verified places:

- **`.map` tracks the Nothing arm.** A Box holding a `Just<T>` maps to
  one holding exactly the callback's return type `U`, where `pipe` over
  the same values gives `Maybe<U>` — the Box restates `map` against the
  held type, so an arm that provably is not there does not reappear.
  `map` adds no Nothing arm of its own and keeps the callback's:
  `Maybe.just(1).map((): string | undefined => undefined)` holds a
  `string | undefined`. The Result side needs no helper for this:
  `Failure<U, never>` self-collapses, so a Success-only Box maps without
  readmitting arms.
- **A mid-chain recovery stays recovered.** After `.fallback(...)`, the
  Box holds a `Success` and the next link's error union starts empty. The
  functional style resurrects the dead arms from the Success phantom at
  the next `pipe` link — recorded here as a wart of the functional style,
  not of the Box.
- **`Result.success` seeds `E = never`**, as `result/success` does since
  the 2026-11-14 amendment to ADR 0001 (it defaulted `E = Error` before,
  which made this default divergent). A known-good seed carries no error
  arm, so a Box chain's union holds exactly what its links contribute.
  **Update, 2026-12-20:** the Box's `success` takes a Box-worded guard,
  `NotPossiblyAnErrorBox`; see the amendment below.

The error-type union itself survives arbitrarily long chains in both
styles — measured at 32 links against the real modules, every arm intact,
both styles identical at every checkpoint apart from the two Box
strengthenings above.

Where the Box is _weaker_, by design: **crossing modules costs a second
statement.** See the next section.

### No cross-Box members

`Maybe.fromResult` and `Result.fromMaybe` are statics with inlined
`instanceof Error` / `=== undefined` checks — the same convention
ADR-0001's bridges use — so the parity requirement never forces a runtime
import between the Box modules. The instance bridges (`.toResult()`,
`.toMaybe()`) that would have forced one are dropped. The naive cycle
actually runs clean under deferred use, but one eager static turns it into
a `ReferenceError` that fires or not depending on which subpath the
_consumer_ imports first — with nothing in CI to catch it. Convention over
gamble.

Crossing therefore costs a second statement — unbox, re-enter through
the other class's factory — and that is the one place the Box is not at
parity with `pipe()`, where the crossing is just the next step.
(Returning another module's Box from a helper would not compile anyway:
the value side works, but declaration emit fails on the inferred return
type. Taking one as a parameter is free — and still forbidden by the
transience rule.)

**Update, 2026-11-18:** the bridge `maybe/fromResult` no longer inlines
its `Error` check; since #91 it calls the shared module-private
`internal/is-error` guard (`Error.prototype` on the prototype chain, by
`isPrototypeOf`, not `instanceof Error`), a module of its own that imports
neither `/maybe` nor `/result`. `result/fromMaybe` still inlines
`=== undefined`. **Update, 2026-12-20:** the static `Maybe.fromResult`
uses that same guard, not an inlined `instanceof Error`; see the
amendment below.

The no-runtime-cycle boundary remains **convention-only**, exactly as
ADR-0001 records for the bridges; the Box modules extend that convention,
and enforcing it with a build-time gate was explicitly ruled out of this
effort's scope (it was declined once already, PR #4).

### Guards, asserts, and narrowing on a Box

The transience rule invites a question the charting decisions did not
answer: how do you _branch_ on a Box without storing one? Answer: **query
and narrow it in place.** The four guards become instance predicates
typed as `this is Box<…>` — `box.isJust()` narrows the same generic class
to a narrower held type (`this is MaybeBox<Exclude<R, undefined>>`), no
subclass hierarchy, verified under `--strict`. Narrowing needs no type
binding, so the unspellable instance type survives untouched.
**Update, 2026-12-27:** `box.isNothing()` narrows to
`MaybeBox<R & undefined>`, which is `undefined` for a held `unknown`;
see the amendment of that date.

The guards _also_ stay as statics under the same name (clause 3). The
overlap creates one trap: `Result.isSuccess(box)` — the static handed a
Box instead of an unboxed value — typechecks and is always true, since a
Box is never an `instanceof Error`. It is closed **softly**: a poison
overload typed `(value: ResultBox<unknown>) => never`, marked
`@deprecated` so editors strike it through. It compiles (hard-erroring a
plain boolean position was judged worse than the strikethrough), but the
`never` kills any narrowing downstream.

`assertJust`/`assertSuccess` exist as chaining instance methods returning
a narrowed Box — they join `orElse` and `fallback` as members that
discharge an arm mid-chain, not terminals. On a Box whose held type
proves the assert must throw (`Failure`-only, `Nothing`-only), the result
collapses to `Box<never>` — the checker saying "this line never returns".

Two narrowing warts are recorded under Consequences: `else` does not
narrow, and narrowing is inert while the held type is an unresolved
generic.

### Side effects: `act` and the `if*` family, on both sides

Running a side effect mid-chain (log, emit a metric) previously required
abusing `map`. It arrives as **`act`** — run a callback over the passing
value, hand the value back unchanged — with conditional forms `ifSuccess`/
`ifFailure` on Result and `ifJust`/`ifNothing` on Maybe. `Fn` and `Call`
have none: their subject is a function, and a side effect over a function
is just composition.

Parity required these to exist as free functions too, so this effort
**adds to the functional API** — the only widening of the destination:
`result/act`, `result/ifSuccess`, `result/ifFailure`, `maybe/act`,
`maybe/ifJust`, `maybe/ifNothing`. Their callback contract, verified
rather than assumed: a `void`-typed callback parameter rejects nothing
under `--strict` (TypeScript's void-assignability special case admits
value-returning _and_ async callbacks silently), so the callbacks are
generic over `R extends NotAPromise<R>` — any synchronous return is
accepted and discarded, a thenable return is a worded compile error. An
unawaited `ifSuccess(async v => save(v))` cannot corrupt the chain's
value, but the reader thinks the chain waited and it didn't — the same
silent-trap species ADR-0003 exists to kill. Deliberate fire-and-forget
stays expressible: `ifSuccess(v => { void track(v) })`.

`act` receives the **whole** value (`Result<T, E>` / `Maybe<T>`);
`ifSuccess`/`ifJust` receive the case's value, `ifFailure` the error, and
`ifNothing` a zero-argument callback — a Nothing carries nothing to
inspect. The functional forms take and return the whole widened type; the
Box members return `this`, preserving narrowing, sanctioned by the
amended parity rule. **Update, 2026-12-23:** the unapplied `result/act`
hands back the type it is applied to; see the amendment of that date.
**Update, 2026-12-27:** the `/maybe` act family takes a value typed
`undefined` alone in both forms, and its unapplied forms hand back the
type they are applied to; see the amendment of that date.

The name `act` was kept over the recommended `tap` even though _Action_
sits on the Call entry's `_Avoid_` list — an Act is something done _to_ a
value in passing, never the callable itself, and CONTEXT.md's Act entry
disambiguates the two the same way the Box entry disambiguates against
_boxed_.

### `Fn` and `Call`

An `Fn` Box holds **any arity**: `.pipe(f)` transforms `ReturnType<R>` and
leaves `Parameters<R>` alone, so an n-ary function chains without a
bridge. `.compose(g)` survives in its own right-to-left direction —
prepending a step replaces the whole parameter list, so it is gated to
unary subjects by the worded `UnaryInput<R>` — and a chain may mix
directions (`.compose(g).pipe(h)`), the accepted cost of keeping both
verbs. There is no `andThen` on `Fn`: nothing flattens. `Fn.identity<T>()`
is the one static whose arity diverges from its free function's (the free
`identity` takes the value; the static takes none and returns the Box of
the identity Mapper).

`tryCatch` is an **`Fn` instance method**, not a `Result` static: it fits
no Result clause — nothing goes in or comes out as a `Result` value — and
it is `.resultify`'s synchronous twin. It is gated by the worded
`NotAsync<R>`, applied as a worded `this` parameter — a defaulted type
parameter is never re-checked at a call site, so the constraint could not
carry the wording; the `this` parameter puts it in the TS2684 diagnostic
even for the zero-arg call.

On `Call`, `abortable` and `resultify` are instance methods — as statics
the class's only two operations would not chain — and the two orders are
**not equivalent**: `.abortable().resultify()` would silently discard the
abort handle (`resultify` builds its own plain promise). That order is
closed by the worded `NotAbortable<R>` — the first thing the Box layer
knows that the free functions structurally cannot, since the free
`resultify` accepts any Call and the discard happens invisibly.

The `Fn`/`Call` overlap is unclosable — every unary function is both — and
is repurposed as the **sanctioned crossing**: `Call` gets no composition
members and no bridge; to adapt a Call's input, leave through `.call`,
compose as an `Fn`, and re-enter `Call.from`.

### What the Box subpaths export

Each Box subpath exports the class's own name (both meanings) and that
subpath's worded guards. Of the layer's own type helpers, only the
**worded guards** are
public — `UnaryInput` and `NotAbortable` on their subpaths, `NotAsync` on
`/fn/box`, `NotPossiblyAnErrorBox` on `/result/box` (since the 2026-12-20
amendment below), joining `NotAResult` and `NotAPromise`, each pinned by its
exact message string. Computed plumbing (`Present`, `Mapped`, `ValueOf`,
`ErrorOf`, the phantom handles) stays module-private — the line
`src/result/index.ts` already draws: a message a consumer will read is
public; machinery is not. The Result-side machinery the Box restates
member types with lives in `src/result/internal.ts`, a module deliberately
absent from the exports map.

## Consequences

- The library gains a second, optional style at near-full parity, and
  ADR-0001's guarantees still hold for everything stored or passed —
  enforced by the checker (no spellable instance type, an error at
  declaration emit of an inferred one) rather than by documentation.
- The root export means `import { Maybe, maybe }` works, and capitalised
  names mean the Box class in value position and the unboxed type in type
  position, everywhere.
- **Bundle cost, measured:** a namespace-only consumer of the
  class-bearing root pays zero bytes. A class import costs what the class
  reaches, not what it counts: `Maybe`, `Result`, and `Fn` land at
  0.27–0.57 kB gzip; `Call` is ~1 kB because `Call.prototype.abortable`
  reaches `AbortablePromise`. Recorded, not acted on.
  **Update, 2026-12-21:** with the bodies built (#226), a class import
  bundled and minified with esbuild and compressed with `gzip -9` is
  about 1.3 kB for `Fn`, because `Fn.prototype.tryCatch` reaches
  `result/tryCatch`, and about 1.9 kB for `Call`.
- **The surface ships with its implementation, in a minor release, and
  nothing publishes before that.** (The original plan named 0.4.0;
  **Update, 2026-12-20:** the wiring and release are #227's, with no
  version named here.) Until then the gap on main is guarded
  by unwiring, not convention: the signature files and their `.test-d.ts`
  pins are on main, but no `/box` subpath is declared in the exports map,
  the root re-exports nothing new, and the `act` family sits in its own
  modules (`src/maybe/act.ts`, `src/result/act.ts`) not re-exported from
  the module indexes — so a mid-gap release ships exactly today's
  package, and the built-but-undeclared state passes
  `assert-exports-resolve` and the api-surface pins as-is.
- The implementation effort inherits: the bodies; the wiring (the four
  `exports` entries, the root re-exports, re-exporting the `act` family
  from its module indexes, and the api-surface list updates that follow);
  runtime tests; README placement; the CHANGELOG entry; extending
  `scripts/assert-exports-resolve.mjs`'s reachability walk to nested
  non-index modules; and extending `test/api-surface/root.test.ts` past
  namespaces to the four class bindings.

### The name collision, and the forms that do not work

A file importing `Maybe` from both `/maybe` and `/maybe/box` is a
duplicate-identifier error, and `import type` does **not** sidestep it —
it relocates it: the type binding wins the name, so the follow-on
diagnostic is `TS2693: 'Maybe' only refers to a type…`, which points at
the wrong problem. The rule the docs must state: in a Box-using file, the
capitalised name comes from the Box subpath or from the root, never from
both it and the functional subpath.

The merged-name mechanism itself is narrow. Only `export const` plus a
locally declared alias works:

| Form                                                                                     | Result                                                                                                                         |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `export const Maybe = MaybeBox` + `export type Maybe<T> = import('./index.js').Maybe<T>` | **works**                                                                                                                      |
| `export const Maybe = MaybeBox` + `export type { Maybe } from './index.js'`              | `TS2323: Cannot redeclare exported variable`                                                                                   |
| `export { MaybeBox as Maybe }` + `export type { MaybeValue as Maybe }`                   | `TS2300` — **and the class wins the type meaning**, so `Maybe<string>` annotates the Box: a silent reversal of the enforcement |

The third row is the dangerous one: a well-meant refactor to matched
export clauses would quietly hand the type meaning to the class. The
source carries a comment saying so; this table is the record of why.

The type alias also restates its module's type-parameter list by hand —
arity, constraints, defaults — because the re-export form is unavailable.
That is the same silent-drift risk as the delegated instance members, and
it gets the same treatment: every alias and member is pinned in
`.test-d.ts` against its module counterpart, so drift fails a test instead
of shipping.

### Known warts, recorded here so the docblocks don't have to

1. **`else` does not narrow.** `this`-predicate narrowing applies in the
   guarded branch only; in the `else` branch use the paired guard.
2. **Narrowing is inert under an unresolved generic.** Inside
   `function f<T>(…)`, `box.isJust()` cannot reduce `Maybe<T>`'s
   conditional; the narrowed type only bites once `T` is concrete.
3. **`Result.isSuccess(box)` typechecks and is always true** — closed
   softly by the deprecated poison overload returning `never`, not
   hard-erroring.
4. **`.map` on a known-empty Box types its callback parameter `never`**
   (`Nothing`-only Maybe): correct — the callback provably never runs —
   but the diagnostic reads oddly at the call site.
5. **The functional style resurrects dead error arms** at the link after
   a mid-chain `fallback`, from the Success phantom; the Box does not.
   A margin note travels with this: an unannotated mid-chain `fallback`
   handler fails to compile in the functional style, and is absent at the
   Box boundary. (A second note, that a plain `success(0)` seed rides an
   `Error` arm the whole functional chain, no longer holds: since the
   2026-11-14 amendment to ADR 0001 it seeds `E = never`, as the Box does.)
6. **Structurally identical error classes cannot be told apart** by
   `ifFailure` — lib.d.ts's `RangeError` vs `SyntaxError` — exactly as
   true of `mapError` today; structurally distinct classes reject
   correctly.
7. **`unbox()` and the getter are no longer interchangeable** since
   `unbox` gained the folding overload.
8. **A dangling Box is accepted.** Nothing forces a terminal; the
   transience rule confines the waste to one function body.
9. **`Result.from(resultInHand)` typechecks and silently degrades.**
   Handed a whole `Result` without explicit type arguments, `from` takes
   the same splitting signature as `result()`: for an object-valued
   `Result` the `Success` half lands in the value arm and the error arm
   keeps a plain `Error` beside the `Failure`, so the result stays a
   nested `Result<Success<…>, Failure<…>>`; for a primitive-valued one it
   flattens (#89). Structurally uncloseable — the phantom markers are optional,
   so no signature can tell a Result from a raw value — hence soft-marked:
   `from`'s docblock steers Results-in-hand at `Result.box`, whose
   parameter is the Result union itself and infers both arms exactly.
   (`box`'s own raw-value degradation to `from`'s behaviour is recorded
   in its docblock, harmless. **Update, 2026-12-20:** `box` no longer
   promises that; see the amendment below.)
10. **A `Success` narrowed out of a `Result` with a nullish value member
    widens back through `Result.box`** (the 2026-12-20 amendment below).
11. **A Box holding only a `Failure` cannot recover to a value through
    `orElse` or `fallback`**, whatever its `T`: `orElse` takes `never`,
    and only a `fallback` callback that produces no value (one that
    throws) compiles (the 2026-12-20 amendment below).
12. **A value known to be absent is typed `never`, on the Box as in the
    free functions**, though each call returns `undefined`:
    `Maybe.from(undefined)`, `Maybe.just(undefined)`,
    `Maybe.fromNullable(null)`, `Maybe.fromResult` of a
    `Result<undefined, E>` or of a `Result<never, E>` whose error the
    bridge recognises (one with `Error.prototype` on its chain; a plain
    object shaped like one is held as a `Just` and returned, still typed
    `never`), and the same calls with an explicit `undefined` or `null`
    type argument, `Maybe.nothing<undefined>()` included, hold `never`,
    as `maybe`,
    `just`, `fromNullable` and `fromResult` return it. A `never` takes
    any callback: `Maybe.from(undefined).act((n: number) => n.toFixed())`
    compiles and throws, and so does the free
    `act((n: number) => n.toFixed(), maybe(undefined))`, through its
    overload for a callback typed over a `Maybe`. A value typed by a
    type parameter constrained to `undefined` misses the act family's
    known-absent overloads too: in
    `function tap<T extends undefined>(x: T) { return ifNothing(() => {}, x) }`
    `tap(undefined)` is typed `never` (the 2026-12-27 amendment below).

## Amendments

### 2026-12-20 — The open Box questions, settled (#223)

Earlier tickets left eight questions to the Box implementation (#89),
which the controller split into one merge request per part: this
amendment (#223), then the Maybe Box (#224), the Result Box (#225), the
`Fn` and `Call` Boxes (#226), and the wiring and release (#227). The
owner made the decisions below through the question tool. The pinned
surface on main (`src/*/box.ts`, their `.test-d.ts` pins and
`src/result/nullish-success.test-d.ts`) matches them; no runtime code
changes here.

**`Result.box` promises exactness for a `Result` only** (from #88 and
#93, ADR 0001's 2026-11-14 and 2026-11-15 amendments). The docblock's
older promise, that a raw value "degrades to exactly `from`'s
behaviour", is dropped: since #88 it held only for some values. A raw
value is not refused as such (the markers are optional); one that
compiles without type arguments is held as whatever inference makes of
it, often a `Result` of itself with an `Error` arm. For example,
`Result.box(rawUser)` and `Result.from(rawUser)` both hold
`Result<BoxUser, Error>`, and both hold `Result<void, Error>` for a
`void` value, but `Result.box(5)` holds `Result<5, Error>` where
`Result.from(5)` holds `Result<number, never>`, and `Result.box(null)`
holds `Result<null, Error>`. A value whose type fits `Error` is held as
a `Failure` of itself: a concrete `Error`, with its own subclass in the
error arm, and also a plain `{ name: 'Error', message: 'invalid' }`,
which `isSuccess` calls a Success at run time. An `any` stays `any`. An
`unknown` value and a union of primitives such as `string | number` do
not compile through `box` (TS2769), where `Result.from` takes both.
Explicit type arguments supply the arms instead of the inferred ones:
with `load(): { id: number }`,
`Result.box<{ id: number }, never>(load())` holds
`Success<{ id: number }, never>`, though `load` may return an `Error`
subclass that has an `id`. Each of these is pinned. The docblock steers
a raw value at `from`. The rejected alternative, giving `box` `from`'s
splitting overload, would have cost a third overload and risked `box`'s
exactness on some Results.

**`Result.failure` defaults `T = never`**, as `result/failure` does
since #88, where it kept `unknown` before. The parity rule (a member's
return type is its counterpart's, or a narrowing of it) required it:
`Failure<unknown, E>` is wider than `Failure<never, E>`. Measured while
deciding: a Box holding only a `Failure` cannot recover to a value
through `orElse` or `fallback` whatever `T` is, because the Box reads
the value type from the Success arm and there is none: `orElse` takes
`never`, and `fallback` takes only a callback that produces no value
(`fallback((err) => { throw err })` compiles, `fallback(() => 0)` does
not). `Result.failure<Invalid, number>(e).orElse(0)` failed under the
`unknown` default too. So the
change costs nothing the old default did not; recovery from a
Failure-only Box goes through `mapError`, which returns a whole `Result`.
Recorded as wart 11.

**`Result.success` takes a Box-worded guard, `NotPossiblyAnErrorBox`.**
It refuses what `result/success`'s `NotPossiblyAnError` refuses (a value
whose type may be an `Error`: `unknown`, `object`, an `Error`, a union
with an `Error` member), with the message `This value may be an Error —
box it with Result.from(), not Result.success()`. It is defined over
`NotPossiblyAnError`, so the two judge an instantiated value type alike,
and it inherits that guard's known limits (ADR 0001's 2026-11-14
amendment): an object type that a plain `Error` does not fit but an
`Error` subclass can passes (a `load(): { id: string }` that returns an
`ErrorWithId`), as do `void` (from a `() => void`), `any`, and an
explicit type argument, which is judged instead of the value. The two
guards are distinct constraints, so a generic wrapper constrained by
`NotPossiblyAnError` cannot forward its `T` to `Result.success`
unchanged. It is exported from `/result/box` as a worded guard, its
message pinned on the alias and its wiring pinned on `Result.success`'s
signature. `success` and `failure` restate `NoInfer` on their phantoms,
as the free functions do. Reusing `NotPossiblyAnError` as is, whose
message names `result()`, and keeping `success` unguarded were the
alternatives declined.

**A narrowed `Success` widening back through `Result.box` is a known
wart** (from #93). With `r: Result<number | undefined, Invalid>`, after
`isSuccess(r) && r !== undefined`, `Result.box(r).unbox()` is
`Result<number | undefined, Invalid>`, because the Success arm's alias
keeps the whole `T`; the free `mapError` widens the same way, and the
structural fixes #93 measured broke more than they fixed. Four
workarounds are pinned beside the wart in `nullish-success.test-d.ts`.
Three give `Result<number, Invalid>`: rebind to a declared
`Result<number, Invalid>`, `map((n: number) => n, r)` first, or name the
type arguments (`Result.box<number, Invalid>(r)`). The fourth boxes the
whole `Result` and drops the `undefined` in an `andThen` link, which
turns a missing Success into a `Failure` of the link's own error, so
with a link error `Other` it gives `Result<number, Invalid | Other>`.
Recorded as wart 10. A Box-only
overload that re-reads a narrowed arm was declined.

**The curried `act` overload must take a `Result` of a `Maybe`** (from
#93). `act(fn)` with a callback over `Result<Maybe<number>, Invalid>`,
applied to a value of that type, fails with TS2345. The first call binds
`A` to the callback's parameter type; only the returned function has `T`
and `E`, and applying it infers `number` and `Error` from the value, so
its parameter is `Result<number, Error> & Result<Maybe<number>,
Invalid>`, which excludes `undefined`. Applying it with explicit
`<number | undefined, Invalid>` compiles. It compiled on 0.4.0. The Result Box implementation (#225) reworks the overload so
that case compiles and `act` of such a callback applied to a
`Maybe<number>` keeps compiling, and turns the `@ts-expect-error` pin in
`nullish-success.test-d.ts` into a compiling one.

**The Result Box mirrors fan-in: `Result.collect` and `Result.attempt`
are static ways in** (from #59, ADR 0001's 2026-11-15 fan-in
amendment). Each restates its `/result` counterpart's signatures and
holds what that function returns, so `Result.collect({ … }).map(…)` and
`Result.attempt((take) => …)` chain on; the `.test-d.ts` pins hold
them at parity, refusals included. They are clause 1 statics, since
each returns a Box, and they never curry. The full-parity rule (every
helper reachable as some member) decided it, though no consumer chains
today; `collect` alone and neither were declined. `collect`'s `build`
constraint `NotOnlyAnError` moved from `src/result/index.ts` to the
module-private `src/result/internal.ts`, with `IsAny`, so the class can
restate it.

Both statics inherit the limits of their `/result` counterparts, pinned
so the Result Box keeps parity knowingly. Each comes from a type that
can hold an `Error` the type does not show: one an `Error` subclass fits
structurally (`object`, an object type such as `{ id: number }`), the
edge ADR 0001's 2026-11-14 amendment records for `success`, or `void`.
No `Error` is assignable to `void` (`const x: void = new Other()` is
refused); it comes in as the return of a callback typed `() => void`,
whose own return type is not checked (`const load: () => void = () =>
new Other()` compiles), the 2026-11-15 update to that amendment. In each the type misplaces a `Failure`, which is
still a `Failure` at run time except where a `build` makes something
else of it (the last case below). A `build` typed to return `void` or
such an object type can hide a `Failure` outside the declared error arm:
with `count: Result<number, Invalid>` and an `Error` subclass `Other`
with an `id: number`,
`Result.collect({ count }, (): { id: number } => new Other())` holds
`Result<{ id: number }, Invalid>`, while at run time, when `count`
succeeds, the `Other` comes back. (**Update, 2026-12-22:** a `build` typed `object` did the same
until #229. It now adds `Error` to the error arm, as a part typed
`object` does: `Result.collect({ count }, (): object => new RangeError())`
holds `Result<object, Invalid | Error>`. See ADR 0001's amendment of that
date.)
And a part handed to `take` whose type an `Error` fits does the same in
`attempt`: with `getPart(): object` returning a RangeError,
`Result.attempt((take: Take<Invalid>) => { take(getPart()); return 1 })`
holds `Result<number, Invalid>`, as the free `Take` docblock records.
With `load(): { id: number }` returning an `Error` subclass `Other`,
three more: an `attempt` body that returns it without calling `take`
(`Result.attempt((_: Take<Invalid>) => load())` holds
`Result<{ id: number }, Invalid>`), and a `collect` part or parts object
of that type with no `build` (`Result.collect({ part: load() })` and
`Result.collect(load())` hold a `Success` with no error arm); the free
functions return a `Failure` in each: the `Other`, or for the parts
object the first `Error` among its own string-keyed properties,
enumerable or not (`cause`, say), if any. With a `build`, the type of
`Result.collect(load(), build)` has no error arm for the `Other` either,
and the value decides what happens. `collect` first scans the object's
own string-keyed properties, enumerable or not, as for any parts object:
the first that holds an `Error`, such as `cause`, is the `Failure`
returned, and `build` never runs. An `Error` at a symbol key or on the
prototype is not scanned. With no failing property, `build` receives the
`Other` as its parts and decides the result:
`(p) => ({ got: Object.keys(p) })` returns a `Success`, typed
`Success<{ got: string[] }, never>`, while `(p) => p` returns the
`Other`, a `Failure`, typed `Success<{ readonly id: number }, never>`.
The kinds differ by place: `take` accepts an `object` or `void` part but
refuses `{ id: number }`; a body may return `void` or `{ id: number }`
but not `object`; and a `collect` member or `build` return typed
`object` adds `Error` to the inferred error arm
(`Result.collect({ part: getPart() })` holds
`Result<{ readonly part: object }, Error>`), where one typed `void` or
`{ id: number }` adds nothing. A typed `Result` is no way out by itself,
since `success(load())` fits `Result<{ id: number }, Invalid>` with the
`Other` in it. What keeps a `Failure` in its arm is to declare the
intended failures there, to keep success types clear of types an `Error`
subclass fits, and to hand `collect` an object of parts made for the
call. Both docblocks say so in usage terms. Changing any of these is a
change to `/result` and the Box together, as #229's change for a `build`
typed `object` was.

**`/best-effort` gets no Box** (from #65 and #117, ADR 0006). The Box
classes stay four, with the hard stop at `Call`. A Best Effort is
already a value-last, curryable module whose chaining style is `pipe()`;
no consumer chains one. A later effort may add a Box if a consumer asks;
none is planned.

**The static `Maybe.fromResult` checks for an `Error` with the
module-private `internal/is-error` guard** (from the review of #105), as
the bridge `maybe/fromResult` and `result/isSuccess` do:
`Error.prototype` on the prototype chain by `isPrototypeOf`, never
`instanceof`, so no `Symbol.hasInstance` hook is consulted, and false on
a value whose chain walk throws. The static and the bridge therefore
answer alike on every input. The guard checks the `Error.prototype` its
own module captured, so an `Error` from another realm, or a value whose
prototype walk throws, counts as a value (a `Just`) even where the type
puts it in the error arm. So does a plain object with an `Error`'s
shape: `{ name: 'Error', message: 'invalid' }` fits the `Error`
constraint with no cast, so `failure` takes it, yet `isSuccess` answers
true for it and both the static and the bridge hand it back as a `Just`.
That is a limit of structural typing, pinned and kept with the chosen
guard. The guard imports neither `/maybe` nor `/result`, so the
no-runtime-cycle convention under "No cross-Box members" holds. An
inlined `instanceof Error` was declined.

What the parts inherit: the Maybe Box (#224) implements
`Maybe.fromResult` over `internal/is-error`; the Result Box (#225)
implements `success`, `failure`, `box`, `collect` and `attempt` as
pinned, and the curried `act` fix above. Not an owner decision but a
consequence of delegating: where the Result Box's guards, asserts and
statics delegate to `/result`, they inherit its existing contracts,
`internal/is-error` with its realm boundary and its answer for a plain
`Error`-shaped object included, and `collect` and `attempt` inherit the
limits above at today's parity, the whole parts object handed to
`collect` with a `build` included. The joint change of the free
`collect` and the Box for a wide `build` landed with #229, before #225,
which implements that signature as pinned. Neither part
changes a pinned signature without an amendment. The Boxes stay out of
the `exports` map and the root entry until the wiring (#227).

### 2026-12-23 — The unapplied `result/act` hands back its argument's type (#225)

The 2026-12-20 amendment left the shape of the curried `act` fix to the
Result Box implementation. The owner chose it through the question tool.
`act(fn)` now returns `<V extends A>(value: V) => V`, where it returned
`<T, E extends Error = Error>(value: Result<T, E> & A) => Result<T, E>`:
it takes any value the callback takes and hands it back with its own
type. A callback over `Result<Maybe<number>, Invalid>` applies to a value
of that type and to a `Maybe<number>`, each handed back as itself, and a
callback over `Result<string, E>` still refuses a `Result<number, E>`.

That is a narrowing of the old return: `act(log)(seed)` with
`seed: Success<number, Invalid>` is `Success<number, Invalid>`, where it
was a `Result<number, Invalid>`. `act` changes nothing, so the narrower type is sound, and
`pipe(input, act(log), map(…))` keeps every arm, as pinned before. The
applied `act(fn, value)`, `ifSuccess` and `ifFailure` keep their
signatures and their widened `Result<T, E>` returns; their curried forms
already took a `Result` of a `Maybe`. The pins are in
`src/result/act.test-d.ts` and `src/result/nullish-success.test-d.ts`.

The alternative declined was `<V extends A>(value: V) =>
Result<ValueOf<V>, ErrorOf<V>>`, which keeps a `Result` return but types
a bare `Maybe<number>` as `Result<number | undefined, never>` and drops
the phantom error type of a Success-only value.

`ifSuccess` and `ifFailure` check for an `Error` with the module-private
`internal/is-error` guard, as `isSuccess` and `isFailure` do; `act`
inspects nothing and hands any value to its callback. All three import
only types from `./index.ts`, which will re-export them at the wiring
(#227). Their `NotAPromise` constraint judges the callback's declared
return type, so a callback typed `() => void` can still return a promise,
which is discarded unawaited.

**`Result.box` refuses a Result Box at run time.** Handed an instance
that carries the Result Box's private field, which its deprecated
overload types as `never`, `box` throws a `TypeError`, where it would
otherwise hold the Box as a value, so a held `Failure` inside it would
read as a `Success`. The private-field check consults no Proxy trap and
no `Symbol.hasInstance`, so a Proxy around a Box, which carries no such
field, is held as a value, though the overload still types it `never`. The guard statics keep the soft behaviour recorded
under "Guards, asserts, and narrowing on a Box": they answer for a Box
without throwing. Unwrapping the Box to its held value was the
alternative declined, since it would make a call the overload marks as
dead code work.

`Result.fromMaybe` delegates to the bridge `result/fromMaybe`, whose
`=== undefined` check stays inlined, so the Box modules keep the
no-runtime-cycle convention under "No cross-Box members".

### 2026-12-27 — The Maybe Box and act family type a wide or known-absent value (#232)

The owner settled both questions through the question tool, and settled
both again on 2026-12-29, after the second review of PR 241 found that
the first forms broke generic callers and point-free use. Before this,
the Maybe Box and the `/maybe` act family got two kinds of value wrong,
and each mistake could give a narrowing that was not true.

**A wide value.** `Maybe<unknown>` is `unknown`, so `Mapped` found no
`Nothing` arm in it: `Maybe.from(v).map(() => 'x')` held a `string` for
`v: unknown` and returned `undefined` when `v` was `undefined`, and
`isNothing()` narrowed the Box to one holding `never`. A Box still holds
what its free counterpart returns and reads its `Just` arm as
`Exclude<R, undefined>`, but its `Nothing` arm is now `R & undefined`:
`undefined` for a `Maybe`, `unknown` or `void`, and `never` for a type
that cannot be `undefined`. So `map` and `andThen` hold
`string | undefined`, as the free `map` returns, and `isNothing()`
narrows the Box to `undefined`. A `void` callback return keeps its arm
the same way.

The cost is precision. A held `unknown` reads as `unknown`, in the
callbacks and after `orElse`, `fallback`, `assertJust` or `isJust()`, so
a later `map` holds `U | undefined` though the Box is known to hold a
`Just`, and a default for it may be any `unknown`, as the free `orElse`
takes. A held `void` reads as `void`. A held `any` stays `any`
throughout, `map` included, where the free `map(() => 'x', anyValue)`
returns `string | undefined`.

Two earlier forms were replaced. The first held the split type
`{} | null | undefined` from the factories on: it needed a conditional
type over the factory's `T`, and
`function a<T>(x: T | undefined): Maybe<T> { return Maybe.from(x).value }`
stopped compiling. The second read a held `unknown` or `void` as
`{} | null` in the members, so a wide value known to be present mapped
to exactly `U`, a default had to be present, and a held `any`'s `map`
held `U | undefined`. It broke generic callers in turn: a `T` taken back
out of `isJust()`, as in
`function f<T extends {}>(x: T | undefined): T | undefined { const b = Maybe.from(x); if (b.isJust()) return b.value; return undefined }`,
a `map` returned as `Maybe<T>`, and an `orElse` given a default typed
`Just<Exclude<Maybe<T>, undefined>>`. The checker relates a generic held
type to `T` only through `Exclude<R, undefined>` itself, and no form of
it reads an `unknown` as `{} | null`. Its `void` reading also lost
`null`: `void` intersected with `{} | null` is `void & {}`, so a
`() => void` callback that returned `null` passed for an object. The
owner chose generic callers over the precise reading.

**A value known to be absent.** `Maybe<T>` is `never` when `T` holds
nothing but `undefined`, so `Maybe.from(undefined)`,
`Maybe.just(undefined)` and `Maybe.fromNullable(null)` hold `never`, as
the free functions return, and so did the applied
`act(fn, nothing<number>())`. A `never` accepts any callback:
`act((n: number) => n.toFixed(), …)` compiled and threw a `TypeError`.

The Box factories keep their single generic signatures, and a
known-absent value stays `never` on them (wart 12). A `map` or
`andThen` of a known `Nothing`, held `never` or narrowed to `undefined`,
holds `Nothing<U> | R & undefined`: `undefined`,
unless the callback returns `never` or `undefined` and the Box holds
`never`. So `Maybe.from(undefined).map(() => 42)` cannot be unboxed as a
`number`, and `act((n: number) => …)` is refused on it. Overloads
ahead of the generic signatures that held `undefined` were tried and dropped on
the owner's word: TypeScript infers nothing through an overloaded
generic passed as a value, so `xs.map(Maybe.from)` and
`pipe(mu, Maybe.from, …)` held `unknown`; the `Result<undefined, E>`
overload of `fromResult` took a success shaped like an `Error`
(`{ name, message }`, without a `stack`) and an `any` as absent; and an
explicit type argument, `Maybe.just<undefined>(undefined)`, went past
them. A single signature returning `undefined` for a `never` breaks
generic callers, as the first wide form did.

The act family takes a value typed `undefined` alone in both forms.
`act`'s callback must accept `undefined`, `ifJust`'s never runs, so its
parameter may be of any type (a thenable return is still refused), and
the applied forms return the value typed `undefined`, or `never` for a
`never`, through an overload ahead of the generic one. That overload
takes a value typed `undefined` or `never` and no other, `any` included,
so `act(fn, anyValue)` stays `any`, and its type parameters line up with
the generic one's, so `act<number, undefined>(fn, undefined)` reaches
it. The generic applied overloads keep their `Maybe<T>` return, so
generic code that returns `act(log, x)` as a `Maybe<T>` still compiles;
`act`'s takes
its callback over `NoInfer<T> | undefined`, so a value typed
`undefined` cannot infer `T` as `never` and admit any callback, and a
third overload takes the value as `Maybe<T>`, for a callback typed over
a `Maybe<X>` of an unresolved `X`. The applied `ifNothing` keeps its
`<T, R>` type parameters. The unapplied forms take the shape the
2026-12-23 amendment gave `result/act`: `act(fn)` returns
`<V extends A>(value: V) => V`, `ifJust(fn)` returns
`<V extends A | undefined>(value: V) => V`, and `ifNothing(fn)` returns
`<V>(value: V) => V`. Each hands back the type it is applied to, which
is never wider than the `Maybe<T>` it returned before, and
`pipe(find(id), act(log), map(…))` keeps its type. Before, the unapplied
forms refused a bare `Nothing`, though `map(f)` takes one. The escape
hatch documented for that, `act(log)<User>(absent)`, no longer compiles:
`<User>` now names the argument's whole type, and the hatch is no longer
needed. Refusing a bare `Nothing` in both forms, with
`maybe<User>(undefined)` as the way in, was declined.

**Parity.** With the factories unchanged, both sides type a known-absent
value `never`, `Result<never, E>` bridged by `fromResult` among them
(wart 12), until the free functions are settled on their own. Two
member types stay wider than their counterparts'. A map over a held
`any` holds `any`, above. And a map whose callback returns `undefined`
holds `undefined` where the free `map` types its `Maybe<undefined>` as
`never`: `Maybe.just(1).map(() => undefined).unbox()` is `undefined`,
`map(() => undefined, 1 as Maybe<number>)` is `never`.

**The Result side needs neither change.** `Result.from(v)` for
`v: unknown` maps to `Result<string, Error>`, a Box holding only a
`Failure` holds a real type, so `act((n: number) => …)` is refused on
it, and the unapplied `result/act` already takes a `Failure` alone.

The pins are in `src/maybe/box.test-d.ts` and
`src/maybe/act.test-d.ts`, generic callers and point-free use included.
The emitted code is unchanged.
