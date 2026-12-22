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
declare function getPart(): object
declare class Other extends Error {
  readonly id: number
}
declare function load(): { id: number }
declare const primitiveUnion: string | number
declare const booleanInput: boolean
declare const other: Other
declare const voidReturning: () => void
declare const unknownInput: unknown
declare const voidInput: void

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
    // @ts-expect-error — an Error beside undefined may be one
    Result.success(userError as Err<1> | undefined)
    expectTypeOf(Result.success(rawUser).unbox()).toEqualTypeOf<
      Success<BoxUser, never>
    >()
  })

  it("success is wired to the Box-worded guard, not result/success's", () => {
    type Wired = <T extends NotPossiblyAnErrorBox<T>, E extends Error = never>(
      value: T,
    ) => ReturnType<typeof Result.success<T, E>>
    // eslint-disable-next-line @typescript-eslint/unbound-method -- the static's type is compared, never called
    expectTypeOf(Result.success).toEqualTypeOf<Wired>()
  })

  it('a contextual type does not reach the phantoms: success and failure restate NoInfer', () => {
    const seeded = Result.success(0) satisfies ReturnType<
      typeof Result.success<number, Err<1>>
    >
    expectTypeOf(seeded.unbox()).toEqualTypeOf<Success<number, never>>()
    const failed = Result.failure(userError) satisfies ReturnType<
      typeof Result.failure<Err<1>, number>
    >
    expectTypeOf(failed.unbox()).toEqualTypeOf<Failure<never, Err<1>>>()
  })

  it("success shares result/success's documented exceptions (inherited limits)", () => {
    const fromVoid = success(voidReturning())
    void fromVoid
    expectTypeOf(Result.success(voidReturning()).unbox()).toEqualTypeOf<
      typeof fromVoid
    >()
    const widened = success<{ id: number }>(new Other())
    void widened
    expectTypeOf(
      Result.success<{ id: number }>(new Other()).unbox(),
    ).toEqualTypeOf<typeof widened>()
    // any passes, the documented exception, and stays any as in success
    expectTypeOf(success(JSON.parse('0'))).toBeAny()
    expectTypeOf(Result.success(JSON.parse('0')).unbox()).toBeAny()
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

  it('a Failure-only Box cannot recover to a value, whatever T is (known wart)', () => {
    // @ts-expect-error — orElse takes never: the Box holds no Success arm
    Result.failure(userError).orElse(0)
    // @ts-expect-error — naming T does not help: the value type is read from the Success arm
    Result.failure<Err<1>, number>(userError).orElse(0)
    // @ts-expect-error — fallback cannot produce a value either
    Result.failure<Err<1>, number>(userError).fallback(() => 0)
    // A fallback that throws compiles: it produces no value.
    Result.failure<Err<1>, number>(userError).fallback((err) => {
      throw err
    })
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

  it("exactness is promised for a Result only: a raw value is held as inference makes of it, which is from's result for an object and not for a primitive", () => {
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
    // void is held as from holds it; an unknown value does not compile
    // through box, where from holds Result<unknown, Error>.
    expectTypeOf(Result.box(voidInput).unbox()).toEqualTypeOf<
      ResultIndex<void, Error>
    >()
    expectTypeOf(Result.from(voidInput).unbox()).toEqualTypeOf<
      ResultIndex<void, Error>
    >()
    // @ts-expect-error — no overload takes an unknown value
    Result.box(unknownInput)
    // @ts-expect-error — nor some unions of primitives, which from takes
    Result.box(primitiveUnion)
    // …while others compile, held like a primitive
    expectTypeOf(Result.box(booleanInput).unbox()).toEqualTypeOf<
      ResultIndex<boolean, Error>
    >()
    // A concrete Error subclass keeps its own subclass in the Failure arm,
    // where from holds it with a never value type.
    expectTypeOf(Result.box(other).unbox()).toEqualTypeOf<
      Failure<Other, Other>
    >()
    expectTypeOf(Result.from(other).unbox()).toEqualTypeOf<
      Failure<never, Other>
    >()
    // So does a plain object of an Error's shape, a Success at run time.
    const shaped = { name: 'Error', message: 'invalid' }
    void shaped
    expectTypeOf(Result.box(shaped).unbox()).toEqualTypeOf<
      Failure<typeof shaped, typeof shaped>
    >()
    expectTypeOf(Result.from(shaped).unbox()).toEqualTypeOf<
      Failure<never, typeof shaped>
    >()
    // any stays any, through both
    expectTypeOf(Result.box(JSON.parse('0')).unbox()).toBeAny()
    expectTypeOf(Result.from(JSON.parse('0')).unbox()).toBeAny()
    expectTypeOf(Result.from(primitiveUnion).unbox()).toEqualTypeOf<
      ResultIndex<string | number, never>
    >()
    expectTypeOf(Result.from(unknownInput).unbox()).toEqualTypeOf<
      ResultIndex<unknown, Error>
    >()
  })

  it('explicit type arguments supply the arms of a raw value, even one that may be an Error', () => {
    expectTypeOf(
      Result.box<{ id: number }, never>(load()).unbox(),
    ).toEqualTypeOf<Success<{ id: number }, never>>()
    // …where inference keeps the Error arm.
    expectTypeOf(Result.box(load()).unbox()).toEqualTypeOf<
      ResultIndex<{ id: number }, Error>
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

  it('collect with a tuple and a build holds what result/collect returns', () => {
    const parity = collect([id, count], ([i, n]) => i.length + n)
    void parity
    expectTypeOf(
      Result.collect([id, count], ([i, n]) => i.length + n).unbox(),
    ).toEqualTypeOf<typeof parity>()
    expectTypeOf(
      Result.collect([id, count], ([i, n]) => i.length + n).unbox(),
    ).toEqualTypeOf<ResultIndex<number, Err<1> | Err<2>>>()
  })

  it('collect refuses what result/collect refuses, each guard on its own', () => {
    // @ts-expect-error — a Promise part is refused, as by result/collect
    Result.collect({ id, later: Promise.resolve(1) })
    // @ts-expect-error — PartsGuard: a thenable part is refused with a build too
    Result.collect({ id, later: { then() {} } }, () => 1)
    // @ts-expect-error — NotAPromise: a build that returns a Promise is refused
    Result.collect({ id }, async (p) => p.id)
    // @ts-expect-error — NotAGenerator: a generator build is refused
    Result.collect({ id }, function* () {
      yield 1
    })
    // @ts-expect-error — NotOnlyAnError: a build that always returns an Error is refused
    Result.collect({ id }, () => new RangeError())
  })

  it('error-shaped parts are refused without a build and compile with one', () => {
    // @ts-expect-error — CollectGuard: the unboxed parts would fit Error
    Result.collect({ name: id, message: id })
    const built = collect({ name: id, message: id }, (p) => p.name)
    void built
    expectTypeOf(
      Result.collect({ name: id, message: id }, (p) => p.name).unbox(),
    ).toEqualTypeOf<typeof built>()
    expectTypeOf(
      Result.collect({ name: id, message: id }, (p) => p.name).unbox(),
    ).toEqualTypeOf<ResultIndex<string, Err<1>>>()
  })

  it('a build typed to return a wide type adds Error to the error arm, as with result/collect', () => {
    const wide = collect({ count }, (): object => new RangeError())
    void wide
    const boxedWide = Result.collect(
      { count },
      (): object => new RangeError(),
    ).unbox()
    expectTypeOf(boxedWide).toEqualTypeOf<typeof wide>()
    expectTypeOf(boxedWide).toEqualTypeOf<ResultIndex<object, Err<2> | Error>>()

    const dict = collect({ id }, (p): Record<string, string> => ({ a: p.id }))
    void dict
    const boxedDict = Result.collect({ id }, (p): Record<string, string> => ({
      a: p.id,
    })).unbox()
    expectTypeOf(boxedDict).toEqualTypeOf<typeof dict>()
    expectTypeOf(boxedDict).toEqualTypeOf<
      ResultIndex<Record<string, string>, Err<1> | Error>
    >()

    const symbols = collect({ count }, (): { [key: symbol]: unknown } => ({}))
    void symbols
    const boxedSymbols = Result.collect(
      { count },
      (): { [key: symbol]: unknown } => ({}),
    ).unbox()
    expectTypeOf(boxedSymbols).toEqualTypeOf<typeof symbols>()
    expectTypeOf(boxedSymbols).toEqualTypeOf<
      ResultIndex<{ [key: symbol]: unknown }, Err<2> | Error>
    >()
  })

  it('a wide plain arm next to a named error keeps Error, as with result/collect', () => {
    const raw = collect({ count }, (): Record<string, string> | Err<3> => ({
      a: 'x',
    }))
    void raw
    const boxedRaw = Result.collect(
      { count },
      (): Record<string, string> | Err<3> => ({ a: 'x' }),
    ).unbox()
    expectTypeOf(boxedRaw).toEqualTypeOf<typeof raw>()
    expectTypeOf(boxedRaw).toEqualTypeOf<
      ResultIndex<Record<string, string>, Err<2> | Err<3> | Error>
    >()

    const marked = collect(
      { count },
      (): object | Failure<never, Err<3>> => ({}),
    )
    void marked
    const boxedMarked = Result.collect(
      { count },
      (): object | Failure<never, Err<3>> => ({}),
    ).unbox()
    expectTypeOf(boxedMarked).toEqualTypeOf<typeof marked>()
    expectTypeOf(boxedMarked).toEqualTypeOf<
      ResultIndex<object, Err<2> | Err<3> | Error>
    >()
  })

  it('a build typed with its Failure union keeps that union, as with result/collect', () => {
    const typed = collect(
      { count },
      (p): ResultIndex<Record<string, number>, Err<3>> => ({ n: p.count }),
    )
    void typed
    const boxedTyped = Result.collect(
      { count },
      (p): ResultIndex<Record<string, number>, Err<3>> => ({ n: p.count }),
    ).unbox()
    expectTypeOf(boxedTyped).toEqualTypeOf<typeof typed>()
    expectTypeOf(boxedTyped).toEqualTypeOf<
      ResultIndex<Record<string, number>, Err<2> | Err<3>>
    >()

    const optedOut = collect(
      { count },
      (p): ResultIndex<Record<string, number>, never> => ({ n: p.count }),
    )
    void optedOut
    const boxedOptedOut = Result.collect(
      { count },
      (p): ResultIndex<Record<string, number>, never> => ({ n: p.count }),
    ).unbox()
    expectTypeOf(boxedOptedOut).toEqualTypeOf<typeof optedOut>()
    expectTypeOf(boxedOptedOut).toEqualTypeOf<
      ResultIndex<Record<string, number>, Err<2>>
    >()

    const raw = collect({ count }, (p): number | Err<3> => p.count)
    void raw
    const boxedRaw = Result.collect(
      { count },
      (p): number | Err<3> => p.count,
    ).unbox()
    expectTypeOf(boxedRaw).toEqualTypeOf<typeof raw>()
    expectTypeOf(boxedRaw).toEqualTypeOf<ResultIndex<number, Err<2> | Err<3>>>()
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

  it('a part or parts object typed to fit an Error subclass puts a Failure in the value arm, as result/collect does (inherited limit)', () => {
    const part = collect({ part: load() })
    void part
    expectTypeOf(Result.collect({ part: load() }).unbox()).toEqualTypeOf<
      typeof part
    >()
    expectTypeOf(Result.collect({ part: load() }).unbox()).toEqualTypeOf<
      Success<{ readonly part: { id: number } }, never>
    >()
    const whole = collect(load())
    void whole
    expectTypeOf(Result.collect(load()).unbox()).toEqualTypeOf<typeof whole>()
    expectTypeOf(Result.collect(load()).unbox()).toEqualTypeOf<
      Success<{ readonly id: number }, never>
    >()
    // A void part hides one too.
    const voidPart = collect({ part: voidInput })
    void voidPart
    expectTypeOf(Result.collect({ part: voidInput }).unbox()).toEqualTypeOf<
      typeof voidPart
    >()
    expectTypeOf(Result.collect({ part: voidInput }).unbox()).toEqualTypeOf<
      Success<{ readonly part: void }, never>
    >()
  })

  it('a part typed object adds Error to the error arm, as with result/collect', () => {
    const wide = collect({ part: getPart() })
    void wide
    expectTypeOf(Result.collect({ part: getPart() }).unbox()).toEqualTypeOf<
      typeof wide
    >()
    expectTypeOf(Result.collect({ part: getPart() }).unbox()).toEqualTypeOf<
      ResultIndex<{ readonly part: object }, Error>
    >()
  })

  it('a typed Result can carry a hidden Error in through success, where result keeps an Error arm (inherited limit)', () => {
    const annotated: ResultIndex<{ id: number }, Err<1>> = success(load())
    void annotated
    expectTypeOf(
      Result.collect({ part: success(load()) }).unbox(),
    ).toEqualTypeOf<Success<{ readonly part: { id: number } }, never>>()
    expectTypeOf(
      Result.collect({ part: result(load()) }).unbox(),
    ).toEqualTypeOf<ResultIndex<{ readonly part: { id: number } }, Error>>()
  })

  it('a parts object typed to fit an Error subclass reaches build, as with result/collect (inherited limit)', () => {
    const built = collect(load(), (p) => ({ got: Object.keys(p) }))
    void built
    expectTypeOf(
      Result.collect(load(), (p) => ({ got: Object.keys(p) })).unbox(),
    ).toEqualTypeOf<typeof built>()
    expectTypeOf(
      Result.collect(load(), (p) => ({ got: Object.keys(p) })).unbox(),
    ).toEqualTypeOf<Success<{ got: string[] }, never>>()
    // A build that returns its argument is typed a Success all the same.
    const freeSame = collect(load(), (p) => {
      expectTypeOf(p).toEqualTypeOf<{ readonly id: number }>()
      return p
    })
    void freeSame
    const same = Result.collect(load(), (p) => {
      expectTypeOf(p).toEqualTypeOf<{ readonly id: number }>()
      return p
    })
    expectTypeOf(same.unbox()).toEqualTypeOf<typeof freeSame>()
    expectTypeOf(same.unbox()).toEqualTypeOf<
      Success<{ readonly id: number }, never>
    >()
  })

  it('a body returning a type an Error subclass fits puts a Failure in the value arm, as result/attempt does (inherited limit)', () => {
    const direct = attempt((_: Take<Err<1>>) => load())
    void direct
    expectTypeOf(
      Result.attempt((_: Take<Err<1>>) => load()).unbox(),
    ).toEqualTypeOf<typeof direct>()
    expectTypeOf(
      Result.attempt((_: Take<Err<1>>) => load()).unbox(),
    ).toEqualTypeOf<ResultIndex<{ id: number }, Err<1>>>()
    // A void body passes the body guard too, as with result/attempt.
    const voidBody = attempt((_: Take<Err<1>>) => voidReturning())
    void voidBody
    expectTypeOf(
      Result.attempt((_: Take<Err<1>>) => voidReturning()).unbox(),
    ).toEqualTypeOf<typeof voidBody>()
    expectTypeOf(
      Result.attempt((_: Take<Err<1>>) => voidReturning()).unbox(),
    ).toEqualTypeOf<ResultIndex<void, Err<1>>>()
  })

  it("the contextual take refuses a part whose error is outside the attempt's E", () => {
    Result.attempt<number, Err<1>>((take) => {
      take(id)
      // @ts-expect-error — Err<2> is not Err<1>
      take(count)
      return 1
    })
  })

  it('the contextual take accepts an object or void part and refuses a raw { id: number }, as with result/attempt', () => {
    Result.attempt<number, Err<1>>((take) => {
      expectTypeOf(take).toEqualTypeOf<Take<Err<1>>>()
      take(getPart())
      take(voidInput)
      // @ts-expect-error — a raw { id: number } is no Result, null, undefined or void
      take(load())
      return 1
    })
    attempt<number, Err<1>>((take) => {
      take(getPart())
      take(voidInput)
      // @ts-expect-error — a raw { id: number } is no Result, null, undefined or void
      take(load())
      return 1
    })
  })

  it('attempt with an unannotated take holds the default Error arm', () => {
    expectTypeOf(
      Result.attempt((take) => take(count) + 1).unbox(),
    ).toEqualTypeOf<ResultIndex<number, Error>>()
  })

  it('attempt refuses what result/attempt refuses', () => {
    // @ts-expect-error — the body must return a plain value at once
    Result.attempt(async () => 1)
    // @ts-expect-error — a generator body is refused
    Result.attempt(function* () {
      yield 1
      return 1
    })
    // @ts-expect-error — a body that returns an Error is refused
    Result.attempt(() => new RangeError())
    // @ts-expect-error — a body typed to return object may return an Error
    Result.attempt(() => getPart())
  })

  it('a part typed object hides a Failure outside E, as with result/attempt (inherited limit)', () => {
    const hidden = attempt((take: Take<Err<1>>) => {
      take(getPart())
      return 1
    })
    void hidden
    expectTypeOf(
      Result.attempt((take: Take<Err<1>>) => {
        take(getPart())
        return 1
      }).unbox(),
    ).toEqualTypeOf<typeof hidden>()
    expectTypeOf(
      Result.attempt((take: Take<Err<1>>) => {
        take(getPart())
        return 1
      }).unbox(),
    ).toEqualTypeOf<ResultIndex<number, Err<1>>>()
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
