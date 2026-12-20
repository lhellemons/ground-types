import { describe, expectTypeOf, it } from 'vitest'
import { Result } from './box.js'
import type { NotPossiblyAnErrorBox } from './box.js'
import {
  assertSuccess,
  attempt,
  collect,
  failure,
  map as mapResult,
  result,
  success,
} from './index.js'
import type {
  ErrorArmOf,
  Failure,
  NotAResult,
  Result as ResultIndex,
  Success,
  Take,
} from './index.js'
import { pipe } from '../fn/index.js'

/**
 * Pins the Result Box surface declared in `./box.ts` — the held type every
 * member tracks, the error-union accumulation, the narrowing, the negative
 * cases the gates exist for, and the merged name's two meanings (see
 * docs/adr/0005-box-classes.md). The assertions come from the typechecked
 * prototype on `prototype/result-box-surface` (#44), which measured against
 * the real `/result` rather than stand-ins.
 */

declare class Err<N extends number> extends Error {
  readonly n: N
}
declare function step<N extends number>(
  n: N,
): (v: number) => ResultIndex<number, Err<N>>
declare const userError: Err<1>
declare const numberOrError: number | Err<1>
declare const maybeString: string | undefined

/* UserFactory stands in for any function returning a Result — the
   library's own factories among them (#51). */
declare class InvalidUser extends Error {
  readonly why: string
}
interface BoxUser {
  readonly id: string
}
declare const UserFactory: {
  from(dto: { id: unknown }): ResultIndex<BoxUser, InvalidUser>
}
declare const rawUser: BoxUser
declare const id: ResultIndex<string, Err<1>>
declare const count: ResultIndex<number, Err<2>>

const full = Result.from<number, Err<1> | Err<2>>(0)
const queried = Result.from<number, Err<1>>(0)

describe('ways in', () => {
  it("from is the boundary lift, and its inference is its counterpart's exactly", () => {
    // Both take the same signature: without type arguments a union splits
    // into the arms; one explicit type argument is the value type, where the
    // value fits it or its default error arm, and two name both arms.
    const fromParity = result(numberOrError)
    void fromParity
    // `.branded`: the two sides are the same type built through different
    // alias paths, which plain toEqualTypeOf reports as a mismatch.
    expectTypeOf(Result.from(numberOrError).unbox()).branded.toEqualTypeOf<
      typeof fromParity
    >()
    expectTypeOf(Result.from<number, Err<1>>(0).unbox()).toEqualTypeOf<
      ResultIndex<number, Err<1>>
    >()
    expectTypeOf(Result.from(0).unbox()).toEqualTypeOf<
      ResultIndex<number, never>
    >()
  })

  it('success seeds with an empty error union — E defaults to never, as result/success does', () => {
    expectTypeOf(Result.success(0).unbox()).toEqualTypeOf<
      Success<number, never>
    >()
  })

  it("…so a chain accumulates exactly the links' arms, with no riding Error arm", () => {
    expectTypeOf(
      Result.success(0).andThen(step(1)).andThen(step(2)).unbox(),
    ).toEqualTypeOf<ResultIndex<number, Err<1> | Err<2>>>()
  })

  it('success refuses a value that may be an Error, as result/success does, naming Result.from', () => {
    // @ts-expect-error — unknown may be an Error
    Result.success(0 as unknown)
    // @ts-expect-error — an Error is never a Success
    Result.success(userError)
    // @ts-expect-error — a union with an Error member may be one
    Result.success(numberOrError)
    // @ts-expect-error — a plain Error fits object
    Result.success({} as object)
    expectTypeOf(Result.success(rawUser).unbox()).toEqualTypeOf<
      Success<BoxUser, never>
    >()
  })

  it("NotPossiblyAnErrorBox's wording is pinned, and it passes what success passes", () => {
    expectTypeOf<
      NotPossiblyAnErrorBox<unknown>
    >().toEqualTypeOf<'This value may be an Error — box it with Result.from(), not Result.success()'>()
    expectTypeOf<
      NotPossiblyAnErrorBox<number | Err<1>>
    >().toEqualTypeOf<'This value may be an Error — box it with Result.from(), not Result.success()'>()
    expectTypeOf<NotPossiblyAnErrorBox<number>>().toEqualTypeOf<unknown>()
    expectTypeOf<NotPossiblyAnErrorBox<BoxUser>>().toEqualTypeOf<unknown>()
  })

  it('failure mirrors its counterpart: error-first, phantom T defaulting to never', () => {
    const failureParity = failure(userError)
    void failureParity
    expectTypeOf(Result.failure(userError).unbox()).toEqualTypeOf<
      typeof failureParity
    >()
    expectTypeOf(Result.failure(userError).unbox()).toEqualTypeOf<
      Failure<never, Err<1>>
    >()
    expectTypeOf(
      Result.failure<Err<1>, number>(userError).unbox(),
    ).toEqualTypeOf<Failure<number, Err<1>>>()
  })

  it('a Failure-only Box has no value type to recover to, whatever T is (known wart)', () => {
    // @ts-expect-error — orElse takes never: the Box holds no Success arm
    Result.failure(userError).orElse(0)
    // @ts-expect-error — naming T does not help: the value type is read from the Success arm
    Result.failure<Err<1>, number>(userError).orElse(0)
    // Recovery goes through mapError, which returns a whole Result.
    expectTypeOf(
      Result.failure<Err<1>, number>(userError)
        .mapError(() => success(0))
        .unbox(),
    ).toEqualTypeOf<Success<0, never>>()
  })

  it('fromMaybe is the inlined crossing, applied form only — statics never curry', () => {
    expectTypeOf(
      Result.fromMaybe(userError, maybeString).unbox(),
    ).toEqualTypeOf<ResultIndex<string, Err<1>>>()
  })
})

describe('box: the way in for a Result in hand (#51)', () => {
  it('a Result in hand boxes with both arms exact — no type arguments, no degraded Error arm', () => {
    expectTypeOf(
      Result.box(UserFactory.from({ id: 'u1' })).unbox(),
    ).toEqualTypeOf<ResultIndex<BoxUser, InvalidUser>>()
  })

  it('…which is what from needs BOTH type arguments to say; forgetting them is the soft trap', () => {
    expectTypeOf(
      Result.from<BoxUser, InvalidUser>(UserFactory.from({ id: 'u1' })).unbox(),
    ).toEqualTypeOf<ResultIndex<BoxUser, InvalidUser>>()
    // The zero-argument form compiles and still degrades for an object
    // value: the `Success` half lands in the value arm and the error arm
    // keeps a plain Error beside the Failure, so the result stays nested —
    // the soft-marked trap box exists to close
    // (docs/adr/0005-box-classes.md). For a primitive-valued Result the
    // overload flattens it; that split is #89's premise.
    expectTypeOf(
      Result.from(UserFactory.from({ id: 'u1' })).unbox(),
    ).toEqualTypeOf<
      ResultIndex<
        Success<BoxUser, InvalidUser>,
        Error | Failure<BoxUser, InvalidUser>
      >
    >()
  })

  it('the boxed chain proceeds from the value arm, error union intact', () => {
    const chained = Result.box(UserFactory.from({ id: 'u1' })).map((u) => {
      expectTypeOf(u).toEqualTypeOf<BoxUser>()
      return u.id
    })
    expectTypeOf(chained.unbox()).toEqualTypeOf<
      ResultIndex<string, InvalidUser>
    >()
  })

  it("exactness is promised for a Result only: a raw value is held as a Result of itself with a plain Error arm, which is from's result for an object and not for a primitive", () => {
    expectTypeOf(Result.box(rawUser).unbox()).toEqualTypeOf<
      ResultIndex<BoxUser, Error>
    >()
    expectTypeOf(Result.from(rawUser).unbox()).toEqualTypeOf<
      ResultIndex<BoxUser, Error>
    >()
    // A primitive keeps Error through box where from drops it
    // (docs/adr/0005-box-classes.md, the 2026-12-20 amendment).
    expectTypeOf(Result.box(5).unbox()).toEqualTypeOf<ResultIndex<5, Error>>()
    expectTypeOf(Result.from(5).unbox()).toEqualTypeOf<
      ResultIndex<number, never>
    >()
    // `null` and `undefined` compile through box since #93 gave them their
    // own Success arm, and keep Error in the error arm like any primitive.
    expectTypeOf(Result.box(null).unbox()).toEqualTypeOf<
      ResultIndex<null, Error>
    >()
    expectTypeOf(Result.box(undefined).unbox()).toEqualTypeOf<
      ResultIndex<undefined, Error>
    >()
  })

  it('the poison overload catches a Box handed back in — soft, like the guard statics', () => {
    expectTypeOf(
      Result.box(Result.box(UserFactory.from({ id: 'u1' }))),
    ).toEqualTypeOf<never>()
  })
})

describe('fan-in: collect and attempt are static ways in, at parity with /result', () => {
  it('collect over an object of parts holds what result/collect returns', () => {
    const collectParity = collect({ id, count })
    void collectParity
    expectTypeOf(Result.collect({ id, count }).unbox()).toEqualTypeOf<
      typeof collectParity
    >()
    expectTypeOf(Result.collect({ id, count }).unbox()).toEqualTypeOf<
      ResultIndex<
        { readonly id: string; readonly count: number },
        Err<1> | Err<2>
      >
    >()
  })

  it('collect over a tuple, and with build, holds what result/collect returns', () => {
    const tupleParity = collect([id, count])
    void tupleParity
    expectTypeOf(Result.collect([id, count]).unbox()).toEqualTypeOf<
      typeof tupleParity
    >()
    const buildParity = collect({ id, count }, (p) => step(3)(p.count))
    void buildParity
    expectTypeOf(
      Result.collect({ id, count }, (p) => step(3)(p.count)).unbox(),
    ).toEqualTypeOf<typeof buildParity>()
  })

  it('…and chains on from the collected parts', () => {
    expectTypeOf(
      Result.collect({ id, count })
        .map((p) => p.count + 1)
        .unbox(),
    ).toEqualTypeOf<ResultIndex<number, Err<1> | Err<2>>>()
  })

  it('collect refuses what result/collect refuses', () => {
    // @ts-expect-error — a Promise part is refused, as by result/collect
    Result.collect({ id, later: Promise.resolve(1) })
    // @ts-expect-error — a build that returns a Promise is refused
    Result.collect({ id }, async (p) => p.id)
  })

  it('attempt holds what result/attempt returns', () => {
    const attemptParity = attempt((take: Take<Err<1>>) => take(id).length)
    void attemptParity
    expectTypeOf(
      Result.attempt((take: Take<Err<1>>) => take(id).length).unbox(),
    ).toEqualTypeOf<typeof attemptParity>()
    expectTypeOf(
      Result.attempt((take: Take<Err<1>>) => take(id).length).unbox(),
    ).toEqualTypeOf<ResultIndex<number, Err<1>>>()
  })

  it('attempt refuses an async body, as result/attempt does', () => {
    // @ts-expect-error — the body must return a plain value at once
    Result.attempt(async () => 1)
  })
})

describe('transforms track the held type', () => {
  it('map stays in the success channel and receives the success value', () => {
    const mapped = full.map((v) => {
      expectTypeOf(v).toEqualTypeOf<number>()
      return String(v)
    })
    expectTypeOf(mapped.unbox()).toEqualTypeOf<
      ResultIndex<string, Err<1> | Err<2>>
    >()
  })

  it("on the full held type the Box's map equals the applied functional form", () => {
    const fullUnboxed = full.unbox()
    const pipeMapped = pipe(
      fullUnboxed,
      mapResult((v: number) => String(v)),
    )
    void pipeMapped
    expectTypeOf(full.map((v) => String(v)).unbox()).branded.toEqualTypeOf<
      typeof pipeMapped
    >()
  })

  it('map on a Success-only Box does not re-admit a Failure arm — Failure<U, never> self-collapses', () => {
    const sure = Result.success(0)
    expectTypeOf(sure.map((v) => String(v)).unbox()).toEqualTypeOf<
      ResultIndex<string, never>
    >()
    expectTypeOf<ResultIndex<string, never>>().toEqualTypeOf<
      Success<string, never>
    >()
  })

  it('andThen accumulates the error union', () => {
    expectTypeOf(full.andThen(step(3)).andThen(step(4)).unbox()).toEqualTypeOf<
      ResultIndex<number, Err<1> | Err<2> | Err<3> | Err<4>>
    >()
  })

  it('mapError translates: the arms collapse to the translation', () => {
    const translated = full.mapError((e) => {
      expectTypeOf(e).toEqualTypeOf<Err<1> | Err<2>>()
      return new Err<9>()
    })
    expectTypeOf(translated.unbox()).toEqualTypeOf<
      ResultIndex<number, Err<9>>
    >()
  })

  it('…and recovery empties the union', () => {
    expectTypeOf(full.mapError(() => success(0)).unbox()).toEqualTypeOf<
      ResultIndex<number, never>
    >()
  })

  it('orElse holds a Success and says so', () => {
    expectTypeOf(full.orElse(0).unbox()).toEqualTypeOf<
      Success<number, Err<1> | Err<2>>
    >()
  })

  it('after a mid-chain fallback the dead arms stay dead — unlike pipe (#49)', () => {
    expectTypeOf(
      full
        .fallback(() => success<number, Err<1> | Err<2>>(0))
        .andThen(step(5))
        .unbox(),
    ).toEqualTypeOf<ResultIndex<number, Err<5>>>()
  })
})

describe('guards, asserts, narrowing', () => {
  it('the instance predicates narrow the same class to a narrower argument', () => {
    if (queried.isSuccess()) {
      expectTypeOf(queried.unbox()).toEqualTypeOf<Success<number, Err<1>>>()
      // …and a narrowed Box maps without re-admitting the Failure arm.
      expectTypeOf(queried.map(String).unbox()).toEqualTypeOf<
        ResultIndex<string, never>
      >()
    }
    if (queried.isFailure()) {
      expectTypeOf(queried.unbox()).toEqualTypeOf<Failure<number, Err<1>>>()
      queried.ifFailure((e) => {
        expectTypeOf(e).toEqualTypeOf<Err<1>>()
      })
    }
  })

  it('assertSuccess chains — not a terminal — and keeps the phantom channel', () => {
    expectTypeOf(queried.assertSuccess().unbox()).toEqualTypeOf<
      Success<number, Err<1>>
    >()
  })

  it('on a Failure-only Box the checker proves the assert always throws', () => {
    const doomed = Result.failure<Err<1>, number>(userError)
    expectTypeOf(doomed.assertSuccess().unbox()).toEqualTypeOf<never>()
  })

  it('the statics survive restatement, pinned by parity with their counterparts', () => {
    const raw = 0 as unknown as ResultIndex<number, Err<1>>
    if (Result.isSuccess(raw)) {
      expectTypeOf(raw).toEqualTypeOf<Success<number, Err<1>>>()
    }
    const assertParity = assertSuccess(raw)
    void assertParity
    expectTypeOf(Result.assertSuccess(raw)).branded.toEqualTypeOf<
      typeof assertParity
    >()
    expectTypeOf(Result.assertSuccess<number, Err<1>>(raw)).toEqualTypeOf<
      Success<number, Err<1>>
    >()
  })

  it('the poison overload is soft: a Box handed to the static resolves to never', () => {
    expectTypeOf(Result.isSuccess(queried)).toEqualTypeOf<never>()
    expectTypeOf(Result.isFailure(queried)).toEqualTypeOf<never>()
  })
})

describe('side effects and terminals', () => {
  it('act receives the whole held union, the if* pair their arm, all three return this', () => {
    const acted = queried
      .act((v) => {
        expectTypeOf(v).toEqualTypeOf<ResultIndex<number, Err<1>>>()
      })
      .ifSuccess((v) => {
        expectTypeOf(v).toEqualTypeOf<number>()
      })
      .ifFailure((e) => {
        expectTypeOf(e).toEqualTypeOf<Err<1>>()
      })
    expectTypeOf(acted).toEqualTypeOf(queried)
  })

  it('the terminals: zero-arg unbox, the fold overload, the getter', () => {
    expectTypeOf(queried.unbox()).toEqualTypeOf<ResultIndex<number, Err<1>>>()
    expectTypeOf(queried.unbox((r) => String(r))).toEqualTypeOf<string>()
    expectTypeOf(queried.result).toEqualTypeOf<ResultIndex<number, Err<1>>>()
  })
})

describe('what must not compile', () => {
  it('map rejects a Result-returning callback — NotAResult names andThen', () => {
    // @ts-expect-error — use andThen for a second fallible step
    full.map((v) => step(1)(v))
  })

  it("map rejects an async callback through NotAResult's thenable arm", () => {
    // @ts-expect-error — resolve first, then compose with .then()
    full.map(async (v) => v)
  })

  it('andThen rejects async through NotAPromise', () => {
    // @ts-expect-error — resolve first, then compose with .then()
    full.andThen(async (v) => success(v))
  })

  it("act's callback must be synchronous too", () => {
    // @ts-expect-error — a side effect must resolve synchronously
    full.act(async () => undefined)
  })

  it('there is no static map or mapError — #42 dissolved the static curries', () => {
    // @ts-expect-error — use box.map, or the functional result/map
    void Result.map
    // @ts-expect-error — use box.mapError, or the functional result/mapError
    void Result.mapError
  })

  it('unbox(undefined) is an argument, not a zero-arg call (ADR 0003)', () => {
    // @ts-expect-error — undefined is not a folding callback
    queried.unbox(undefined)
  })

  it('the transience rule is checker-enforced: a Box cannot travel through the type', () => {
    // @ts-expect-error — unbox first; the boxed form has no spellable type
    const stored: Result<number, Error> = Result.from(0)
    void stored
  })

  it('the private constructor closes direct construction', () => {
    // @ts-expect-error — instances come only from the static factories
    void new Result()
  })

  it("NotAResult's wording is pinned", () => {
    expectTypeOf<
      NotAResult<ResultIndex<number, Error>>
    >().toEqualTypeOf<'This callback returns a Result — use andThen, not map'>()
  })
})

describe('the merged name', () => {
  it('the type meaning is the module type, defaults included', () => {
    expectTypeOf<Result<number>>().toEqualTypeOf<ResultIndex<number, Error>>()
    expectTypeOf<Result<number, Err<1>>>().toEqualTypeOf<
      ResultIndex<number, Err<1>>
    >()
  })

  it('the alias restates the arity: the value argument is required', () => {
    // @ts-expect-error — bare Result does not resolve, exactly like the module type
    expectTypeOf<Result>().toBeUnknown()
  })
})

describe('Result.from as a bare callback', () => {
  it('refuses a bare number callback declared to return a string Box', () => {
    type StringBox = ReturnType<typeof Result.from<string>>
    // @ts-expect-error - the bare factory is checked like the wrapper
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const bare: (v: number) => StringBox = Result.from
    // @ts-expect-error - the wrapper checks the actual number Box
    const wrapped: (v: number) => StringBox = (v: number) => Result.from(v)
    void [bare, wrapped]
  })

  it('refuses a bare plain-Error callback declared to return a narrower error arm', () => {
    type InvalidBox = ReturnType<typeof Result.from<number, InvalidUser>>
    // @ts-expect-error - a plain Error is not InvalidUser
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const bare: (e: Error) => InvalidBox = Result.from
    void bare
  })

  it('keeps the value and error arms for a bare array callback', () => {
    const mixed = null as unknown as (number | InvalidUser)[]
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const boxes = mixed.map(Result.from)
    expectTypeOf(boxes[0].unbox()).toEqualTypeOf<
      ResultIndex<number, InvalidUser>
    >()
  })

  it('refuses one explicit type argument on a value that may be an Error (Breaking)', () => {
    const x = null as unknown as number | InvalidUser
    // @ts-expect-error - name the error type as well: Result.from<number, Error>(x)
    void Result.from<number>(x)
    expectTypeOf(Result.from<number, Error>(x).unbox()).toEqualTypeOf<
      ResultIndex<number, Error>
    >()
  })

  it('accepts a plain Error under a narrower explicit error type (known limit)', () => {
    // Known limit, accepted by the owner (#204): see result's counterpart.
    expectTypeOf(
      Result.from<number | Error, InvalidUser>(new Error()).unbox(),
    ).toEqualTypeOf<ResultIndex<number, InvalidUser>>()
  })

  it('keeps a generic error arm through an explicit-type-argument wrapper', () => {
    function lift<E extends Error>(v: number | E) {
      return Result.from<number, E>(v)
    }
    function liftChecked<E extends Error>(
      v: number | E,
    ): ResultIndex<number, E> {
      return Result.from<number, E>(v).unbox()
    }
    expectTypeOf(lift(userError).unbox()).toEqualTypeOf<
      ResultIndex<number, Err<1>>
    >()
    void liftChecked
  })

  it('does not accept a Result<T, E> into a variable seeded by Result.from<T, E> in generic code (known limit)', () => {
    // See result's counterpart: the value arm is `Exclude<T, Error>`. Accepted
    // by the owner as a documented break (#204); annotate the variable.
    function choose<T extends number, E extends Error>(
      x: T | E,
      fallback: ResultIndex<T, E>,
    ) {
      let current = Result.from<T, E>(x).unbox()
      const seeded = current
      // @ts-expect-error - annotate: let current: Result<T, E> = ...
      current = fallback
      let annotated: ResultIndex<T, E> = Result.from<T, E>(x).unbox()
      const first = annotated
      annotated = fallback
      return [seeded, current, first, annotated]
    }
    void choose
  })

  it('does not fit a bare Result.from into a generic adapter with a broad declared return type (known limit)', () => {
    // Accepted by the owner as a documented break (#204).
    type Wide = ReturnType<typeof Result.from<unknown>>
    // @ts-expect-error - name the type argument: xs.map(Result.from<unknown>)
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const wideMap = <T>(xs: T[]): Wide[] => xs.map(Result.from)
    // @ts-expect-error - name the type argument: p.then(Result.from<unknown>)
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const wideThen = <T>(p: Promise<T>): Promise<Wide> => p.then(Result.from)
    const wideMapNamed = <T>(xs: T[]): Wide[] =>
      // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
      xs.map(Result.from<unknown>)
    const wideThenNamed = <T>(p: Promise<T>): Promise<Wide> =>
      // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
      p.then(Result.from<unknown>)
    void [wideMap, wideThen, wideMapNamed, wideThenNamed]
  })

  it('does not take a union of array types as a bare map callback (known limit)', () => {
    // Accepted by the owner with the broad-return break (#204).
    // @ts-expect-error - wrap it or name the type argument
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const bare = <T, U>(xs: T[] | U[]) => xs.map(Result.from)
    const wrapped = <T, U>(xs: T[] | U[]) => xs.map((x) => Result.from(x))
    const named = <T, U>(xs: T[] | U[]) =>
      // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
      xs.map(Result.from<T | U>)
    void [bare, wrapped, named]
  })

  it('does not fit a generic contract with a broad return (Breaking)', () => {
    type Wide = ReturnType<typeof Result.from<unknown>>
    // @ts-expect-error - assign Result.from<unknown>
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const bare: <T>(x: T) => Wide = Result.from
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const named: <T>(x: T) => Wide = Result.from<unknown>
    void [bare, named]
  })

  it('does not wrap a generic Result in another Result through Result.from (Breaking)', () => {
    type In<T> = ResultIndex<T, InvalidUser>
    type Out<T> = ResultIndex<In<T>, Error>
    const named = <T>(x: In<T>): Out<T> =>
      // @ts-expect-error - declare the flat Result<T, Error>
      Result.from<In<T>, Error>(x).unbox()
    const inferred = <T>(x: In<T>): Out<T> =>
      // @ts-expect-error - declare the flat Result<T, Error>
      Result.from(x).unbox()
    const excluded = <T>(x: In<T>) =>
      // @ts-expect-error - naming the Exclude does not help
      Result.from<Exclude<In<T>, Error>, Error>(x)
    void [named, inferred, excluded]
  })

  it('does not fit Result.from of a nullish value into a broad declared return type (Breaking)', () => {
    // Accepted by the owner with the broad-return break (#204).
    type Wide = ReturnType<typeof Result.from<unknown>>
    type Nothing = ReturnType<typeof Result.from<undefined>>
    // @ts-expect-error - name the type argument or the nullish type
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const contract: (x: undefined) => Wide = Result.from
    // @ts-expect-error - name the type argument or the nullish type
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    void [undefined].map<Wide>(Result.from)
    // @ts-expect-error - name the type argument or the nullish type
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    void Promise.resolve(undefined).then<Wide>(Result.from)
    const unboxed = (x: undefined): ResultIndex<unknown> =>
      // @ts-expect-error - Result.from<unknown>(x)
      Result.from(x).unbox()
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const named: (x: undefined) => Wide = Result.from<unknown>
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const nullish: (x: undefined) => Nothing = Result.from
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    void [undefined].map<Nothing>(Result.from)
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    void Promise.resolve(undefined).then<Nothing>(Result.from)
    const unboxedNamed = (x: undefined): ResultIndex<unknown> =>
      Result.from<unknown>(x).unbox()
    void [contract, unboxed, named, nullish, unboxedNamed]
  })

  it('does not take a union of promise types as a bare then callback (Breaking)', () => {
    const bare = <T, U>(p: Promise<T> | Promise<U>) =>
      // @ts-expect-error - name the type argument: p.then(Result.from<T | U>)
      // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
      p.then(Result.from)
    const named = <T, U>(p: Promise<T> | Promise<U>) =>
      // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
      p.then(Result.from<T | U>)
    void [bare, named]
  })

  it('does not fit Array.from or Promise.all into a broad declared return type (known limit)', () => {
    type Wide = ReturnType<typeof Result.from<unknown>>
    // @ts-expect-error - name the type argument: Result.from<unknown>
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    const from = <T>(xs: T[]): Wide[] => Array.from(xs, Result.from)
    const all = <T>(xs: T[]): Promise<Wide[]> =>
      // @ts-expect-error - name the type argument: Result.from<unknown>
      // eslint-disable-next-line @typescript-eslint/unbound-method, @typescript-eslint/await-thenable -- under test
      Promise.all(xs.map(Result.from))
    const fromNamed = <T>(xs: T[]): Wide[] =>
      // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
      Array.from(xs, Result.from<unknown>)
    const allNamed = <T>(xs: T[]): Promise<Wide[]> =>
      // eslint-disable-next-line @typescript-eslint/unbound-method, @typescript-eslint/await-thenable -- under test
      Promise.all(xs.map(Result.from<unknown>))
    void [from, all, fromNamed, allNamed]
  })

  it('does not fit a bare Result.from of a generic E into a declared return naming E (Breaking)', () => {
    // Accepted by the owner as a documented break (#204).
    type Boxed<E extends Error> = ReturnType<typeof Result.from<unknown, E>>
    const unboxed = <E extends Error>(x: E): ResultIndex<unknown, E> =>
      // @ts-expect-error - Result.from<never, E>(x)
      Result.from(x).unbox()
    const map = <E extends Error>(xs: E[]): Boxed<E>[] =>
      // @ts-expect-error - wrap it: Result.from<never, E>(x)
      // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
      xs.map(Result.from)
    const then = <E extends Error>(p: Promise<E>): Promise<Boxed<E>> =>
      // @ts-expect-error - wrap it: Result.from<never, E>(x)
      // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
      p.then(Result.from)
    const from = <E extends Error>(xs: E[]): Boxed<E>[] =>
      // @ts-expect-error - wrap it: Result.from<never, E>(x)
      // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
      Array.from(xs, Result.from)
    const all = <E extends Error>(xs: E[]): Promise<Boxed<E>[]> =>
      // @ts-expect-error - wrap it: Result.from<never, E>(x)
      // eslint-disable-next-line @typescript-eslint/unbound-method, @typescript-eslint/await-thenable -- under test
      Promise.all(xs.map(Result.from))
    void [unboxed, map, then, from, all]
  })

  it('fits Result.from of a generic E into a declared return once both type arguments are named', () => {
    type Boxed<E extends Error> = ReturnType<typeof Result.from<unknown, E>>
    const unboxed = <E extends Error>(x: E): ResultIndex<unknown, E> =>
      Result.from<never, E>(x).unbox()
    const map = <E extends Error>(xs: E[]): Boxed<E>[] =>
      xs.map((x) => Result.from<never, E>(x))
    const then = <E extends Error>(p: Promise<E>): Promise<Boxed<E>> =>
      p.then((x) => Result.from<never, E>(x))
    const from = <E extends Error>(xs: E[]): Boxed<E>[] =>
      Array.from(xs, (x) => Result.from<never, E>(x))
    const all = <E extends Error>(xs: E[]): Promise<Boxed<E>[]> =>
      // eslint-disable-next-line @typescript-eslint/await-thenable -- under test
      Promise.all(xs.map((x) => Result.from<never, E>(x)))
    void [unboxed, map, then, from, all]
  })

  it('takes a nested promise as a bare then callback, holding the inner promise', () => {
    const p = null as unknown as Promise<Promise<number>>
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    expectTypeOf(p.then(Result.from)).toEqualTypeOf<
      Promise<ReturnType<typeof Result.from<Promise<number>, Error>>>
    >()
  })

  it('takes a nested promise-like as a bare then callback, holding it', () => {
    const p = null as unknown as Promise<PromiseLike<number>>
    // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
    expectTypeOf(p.then(Result.from)).toEqualTypeOf<
      Promise<ReturnType<typeof Result.from<PromiseLike<number>, Error>>>
    >()
  })

  it('reads an instantiation expression as the direct call (Breaking)', () => {
    type Boxed = ReturnType<typeof Result.from<number>>
    expectTypeOf<Boxed>().toEqualTypeOf<
      ReturnType<typeof Result.from<number, never>>
    >()
  })

  it('keeps the inferred error arm for a generic wrapper annotated with it', () => {
    type Lifted<T> = ResultIndex<Exclude<T, Error>, ErrorArmOf<T>>
    const wrapped = <T>(x: T): Lifted<T> => Result.from(x).unbox()
    void wrapped
  })

  it('keeps the value and error arms for a bare promise callback', () => {
    const p = Promise.resolve(null as unknown as number | InvalidUser)
    const unboxed = async () =>
      // eslint-disable-next-line @typescript-eslint/unbound-method -- under test
      (await p.then(Result.from)).unbox()
    expectTypeOf(unboxed).returns.resolves.toEqualTypeOf<
      ResultIndex<number, InvalidUser>
    >()
  })
})
