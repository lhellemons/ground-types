/* PROTOTYPE #120 — the fan-in type holes, one section per item, as the owner
   was shown them on main at 95ddeb0. Every line typechecks as written
   (`tsc -p prototypes/120`); a `@ts-expect-error` marks a line the compiler
   refuses, and one marked "closed by #120" a hole the change closed in the
   types. Items 3, 6 and 11 are also closed at run time: `attempt` and a
   `build` throw a `TypeError` for a returned Promise or generator. Each
   section says what the type claimed and what ran. The decisions are in
   ADR 0001's 2026-12-13 amendment. */
/* eslint-disable */
import {
  attempt,
  collect,
  failure,
  isFailure,
  success,
  tryCatch,
} from '../../src/result/index.js'
import type { Result, Take } from '../../src/result/index.js'
import type { Branded } from '../../src/brand/index.js'

class InvalidId extends Error {
  readonly kind = 'InvalidId' as const
}
class InvalidCount extends Error {
  readonly kind = 'InvalidCount' as const
}
type Id = Branded<string, 'Id'>
type Count = Branded<number, 'Count'>
declare function id(raw: string): Result<Id, InvalidId>
declare function count(raw: number): Result<Count, InvalidCount>
declare const raw: unknown

// ── Item 1: a plain member that may hold an Error ──────────────────────────
// Typed Result<{ id: Id; x: unknown }, InvalidId>. If `raw` is an Error at
// run time, collect returns it as the Failure, outside InvalidId.
const item1 = collect({ id: id('a'), x: raw })
// `result(raw)` gives that member `Error`; `success(raw)` refuses it.
// @ts-expect-error - success refuses a value that may be an Error
success(raw)

// ── Item 2: an attempt body whose value may be an Error ────────────────────
// Typed Result<unknown, InvalidId>: the body returns a Failure of another
// type, and isFailure narrows it to InvalidId.
const item2 = (s: string): Result<unknown, InvalidId> =>
  // @ts-expect-error - closed by #120, item 2
  attempt((take) => {
    take(id(s))
    return failure(new InvalidCount('x'))
  })
// The same with explicit type arguments.
// @ts-expect-error - closed by #120, item 2
const item2b = attempt<Result<Id, InvalidCount>, InvalidId>((take) =>
  failure(new InvalidCount(take(id('a')))),
)
if (isFailure(item2b)) item2b.kind satisfies 'InvalidId' // an InvalidCount runs here

// ── Item 3: generators the guard misses ────────────────────────────────────
// Refused: a function* with no return annotation.
// @ts-expect-error - attempt refuses a generator body
attempt(function* () {
  yield 1
})
// Accepted: annotated as an iterator, or with T given as a type a generator
// fits. attempt returns the generator object as a Success, and a take in it
// runs on the first next(), after attempt returned.
const item3a = attempt(function* (take): IterableIterator<Id> {
  yield take(id('a'))
})
// @ts-expect-error - closed by #120, items 2 and 3
const item3b = attempt<object>(function* () {
  yield 1
})
// tryCatch has no generator guard: its function body runs only on next(),
// outside the try.
// @ts-expect-error - closed by #120, item 3
const item3c = tryCatch(function* () {
  yield 1
})

// ── Item 4: a Promise member ───────────────────────────────────────────────
declare const pending: Promise<Result<Id, InvalidId>>
// Typed Result<{ p: Promise<…> }, never>: always a Success, its Failure
// never seen. map, tryCatch and build refuse a Promise.
// @ts-expect-error - closed by #120, item 4
const item4 = collect({ p: pending })

// ── Item 5: a take part that may hold an Error ─────────────────────────────
declare const asObject: object
const item5 = (): Result<Id, InvalidId> =>
  attempt((take) => {
    take(asObject) // accepted: if it is an InvalidCount, the attempt returns it
    return take(id('a'))
  })

// ── Item 6: an async body or build widened to void, unknown or {} ──────────
const widened: (take: Take<Error>) => unknown = async () => 1
// @ts-expect-error - closed by #120, item 2
const item6a = attempt(widened) // a Promise, returned as a Success
// @ts-expect-error - closed by #120, item 2
const item6b = attempt<unknown>(async () => 1)
const item6c = tryCatch(widened as () => unknown)
const asyncBuild: (parts: { readonly n: Count }) => unknown = async () => 1
const item6d = collect({ n: count(1) }, asyncBuild)
// Refused: an inline async body with no type arguments.
// @ts-expect-error - attempt refuses an async body
attempt(async () => 1)

// ── Item 7: getter and Proxy parts ─────────────────────────────────────────
let reads = 0
const flaky = {
  get id(): Result<Id, InvalidId> {
    return reads++ === 0 ? ('a' as Id) : new InvalidId()
  },
}
const item7 = collect(flaky) // a Success: the first read was checked
// if (!isFailure(item7)) item7.id  — typed Id, an InvalidId on this read

// ── Item 8: a list intersection or Array subclass ──────────────────────────
declare const branded: Branded<Result<Id, InvalidId>[], 'Ids'>
// A mapped object, not readonly Id[]: its methods still see boxed elements.
const item8 = collect(branded)

// ── Item 9: an Error-shaped object of parts, or member ─────────────────────
// Typed never: the unboxed parts { name, message, level } fit Error, so the
// Success arm drops out, while at run time it is a Success.
// @ts-expect-error - closed by #120, item 9
const item9a = collect({ name: 'n', message: 'm', level: 1 })
// A member: author is typed never and added to the error union.
declare const author: { name: string; message: string }
const item9b = collect({ id: id('a'), author })

// ── Item 10: members the type does not declare ─────────────────────────────
const full = { id: id('a'), n: count(-1) }
const view: { id: Result<Id, InvalidId> } = full
// Typed InvalidId on failure; at run time the InvalidCount of `n`.
const item10a = collect(view)
const narrow: { id: string } = { id: 'a', n: count(-1) } as { id: string }
// Typed Result<{ id: string }, never>: the Failure is typed as a Success.
const item10b = collect(narrow)

// ── Item 11: a generator build ─────────────────────────────────────────────
// Accepted: collect's build has only the Promise guard.
// @ts-expect-error - closed by #120, item 11
const item11 = collect({ n: count(1) }, function* ({ n }) {
  yield n
})

// ── Item 12: code generic in the value type ────────────────────────────────
function all<V>(rs: Result<V, InvalidId>[]): Result<readonly V[], InvalidId> {
  // @ts-expect-error - ValueOf<Result<V, InvalidId>> and Failed<…> stay unresolved
  return collect(rs)
}

// ── Item 13: a bare type parameter as attempt's value ──────────────────────
function pass<T>(value: T) {
  // @ts-expect-error - T is not assignable to NotAPromise<T> & NotAGenerator<T>
  attempt(() => value)
  tryCatch(() => value)() // accepted
  return collect({ n: count(1) }, () => value) // accepted
}

// ── Item 17: a sparse list ─────────────────────────────────────────────────
// collect walks every index below length: a hole-only list of length 2**26
// takes about 0.6 s, one near 2**32 tens of seconds.
const item17 = () => collect(new Array<Result<Id, InvalidId>>(2 ** 26))
