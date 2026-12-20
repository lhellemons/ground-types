/* Type-level pins for the never defaults, the `success` guard, the `Success`
   marker and `result()`'s splitting signature (docs/adr/0001-unboxed-maybe-
   and-result.md, the 2026-11-14 amendment): the early returns that need no
   type arguments, both ADR 0001 guarantees, and every Breaking case. */
/* eslint-disable @typescript-eslint/no-empty-object-type -- `{}` is the point: the guard and the error arm must treat the empty object as a value an Error fits */
import { describe, expectTypeOf, it } from 'vitest'
import {
  catchOnly,
  failure,
  isFailure,
  isSuccess,
  result,
  success,
  tryCatch,
} from './index.js'
import type {
  ErrorArmFor,
  ErrorArmOf,
  Failure,
  NotPossiblyAnError,
  Result,
  Success,
} from './index.js'
import { definePrimitiveValueObject } from '../value-object/index.js'
import type { Branded } from '../brand/index.js'

class Invalid extends Error {
  readonly code = 'invalid' as const
}
class Other extends Error {
  readonly code = 'other' as const
}

declare function step(): Result<number, Invalid>

describe('early returns without type arguments', () => {
  it('success() at a site typed to a narrower error class', () => {
    const f = (n: number): Result<number, Invalid> => success(n)
    expectTypeOf(f).returns.toEqualTypeOf<Result<number, Invalid>>()
  })

  it('failure() at a site typed to an error union', () => {
    const f = (): Result<number, Invalid | Other> => failure(new Invalid('x'))
    expectTypeOf(f).returns.toEqualTypeOf<Result<number, Invalid | Other>>()
  })

  it('result() at a site typed to a narrower error class', () => {
    const f = (x: number | Invalid): Result<number, Invalid> => result(x)
    expectTypeOf(f).returns.toEqualTypeOf<Result<number, Invalid>>()
  })

  it('re-wrapping a narrowed failure into a Result with a different T', () => {
    const f = (): Result<string, Invalid | Other> => {
      const r = step()
      if (isFailure(r)) return failure(r)
      return success(String(r))
    }
    expectTypeOf(f).returns.toEqualTypeOf<Result<string, Invalid | Other>>()
  })

  it('failure() of a narrowed failure nests it in the error arm (phantom-intersection)', () => {
    const narrowed = null as unknown as Failure<number, Invalid>
    expectTypeOf(failure(narrowed)).toEqualTypeOf<
      Failure<never, Failure<number, Invalid>>
    >()
  })

  it('the narrowed success is usable as the value', () => {
    const r = step()
    if (isSuccess(r)) {
      expectTypeOf(r).toExtend<number>()
    }
  })
})

describe('ADR 0001 safety properties', () => {
  it('rejects a plain Error where a narrower error class is expected', () => {
    // @ts-expect-error - Error is not Invalid
    const f = (): Result<number, Invalid> => failure(new Error('x'))
    void f
    // @ts-expect-error - Error is not Invalid
    const g = (x: number | Error): Result<number, Invalid> => result(x)
    void g
  })

  it('result() of an unknown value keeps its Error arm, and of an any value stays any', () => {
    // `Extract<unknown, Error>` is `never`, which would collapse the Result
    // to its Success arm and let a caught plain Error pass where a narrower
    // class is required. The overload falls back to `Error` instead.
    const caught = null as unknown
    const take = (_r: Result<unknown, Invalid>): void => undefined
    const r = result(caught)
    expectTypeOf(r).toEqualTypeOf<Result<unknown, Error>>()
    // @ts-expect-error - Error is not Invalid
    take(r)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment -- `any` is the case under test
    const loose = null as any
    // `any` stays `any`, as it passes every constraint: nothing downstream
    // can be rejected for it, and nothing needs it to keep an Error arm.
    expectTypeOf(result(loose)).toBeAny()
  })

  it('result() of a supertype of Error keeps its Error arm', () => {
    // `Extract<object, Error>` is `never` too: every type an Error is
    // assignable to, without being one, needs the same fallback.
    const take = (_r: Result<unknown, Invalid>): void => undefined
    const o = null as unknown as object
    expectTypeOf(result(o)).toEqualTypeOf<Result<object, Error>>()
    // @ts-expect-error - Error is not Invalid
    take(result(o))
    const empty = null as unknown as {}
    expectTypeOf(result(empty)).toEqualTypeOf<Result<{}, Error>>()
    const shaped = null as unknown as { message: string }
    expectTypeOf(result(shaped)).toEqualTypeOf<
      Result<{ message: string }, Error>
    >()
    try {
      throw new Error('x')
    } catch (e) {
      if (typeof e === 'object' && e !== null) {
        // @ts-expect-error - Error is not Invalid
        take(result(e))
      }
    }
    // An Error itself has no Success arm left.
    expectTypeOf(result(new Error('x'))).toEqualTypeOf<Failure<never, Error>>()
    // A union keeps each Error member as itself.
    const u = null as unknown as number | Invalid | Other
    expectTypeOf(result(u)).toEqualTypeOf<Result<number, Invalid | Other>>()
  })

  it('a plain Error is rejected where T admits an object', () => {
    // With `failure`'s `T` defaulting to `never`, `Failure<never, Error>`
    // would fit `Success<unknown, Invalid>` structurally: its phantom
    // `never` passes and an Error object satisfies `unknown`. `Success`
    // carries `[_error]?: never`, which no Failure can satisfy.
    // @ts-expect-error - Error is not Invalid
    const a = (): Result<unknown, Invalid> => failure(new Error('x'))
    // @ts-expect-error - Error is not Invalid
    const b = (): Result<object, Invalid> => failure(new Error('x'))
    // @ts-expect-error - Error is not Invalid
    const c = (): Result<{}, Invalid> => failure(new Error('x'))
    // @ts-expect-error - Error is not Invalid
    const d = (): Result<{ id?: string }, Invalid> => failure(new Error('x'))
    // @ts-expect-error - Error is not Invalid
    const e = (err: Error): Result<unknown, Invalid> => result(err)
    const take = (_r: Result<unknown, Invalid>): void => undefined
    const x = null as unknown as Error | Invalid
    // @ts-expect-error - Error is not Invalid
    take(result(x))
    void [a, b, c, d, e]
  })

  it('result() of an object type that can hide an Error subclass keeps an Error arm', () => {
    // `Other` is assignable to `{ code: string }`, so a value of that type
    // may be an Error at runtime; the arm must say so, as on 0.4.0.
    const hidden: { code: string } = new Other('x')
    expectTypeOf(result(hidden)).toEqualTypeOf<
      Result<{ code: string }, Error>
    >()
    // @ts-expect-error - Error is not Invalid
    const accepted: Result<{ code: string }, Invalid> = result(hidden)
    void accepted
    // A primitive, branded or not, provably holds no Error.
    const email = '' as Branded<string, 'Email'>
    expectTypeOf(result(email)).toEqualTypeOf<
      Result<Branded<string, 'Email'>, never>
    >()
    const five: number = 5
    expectTypeOf(result(five)).toEqualTypeOf<Result<number, never>>()
    expectTypeOf(result(null)).toEqualTypeOf<Result<null, never>>()
    // `undefined` is on `ErrorArmOf`'s primitive list: dropping it gives the
    // `undefined` member of a union an `Error` arm.
    expectTypeOf(result(undefined as number | undefined)).toEqualTypeOf<
      Result<number | undefined, never>
    >()
    const yes: boolean = Boolean(1)
    expectTypeOf(result(yes)).toEqualTypeOf<Result<boolean, never>>()
    const big: bigint = 1n
    expectTypeOf(result(big)).toEqualTypeOf<Result<bigint, never>>()
    expectTypeOf(result(Symbol('s'))).toEqualTypeOf<Result<symbol, never>>()
  })

  it('success() rejects a value whose type may hold an Error', () => {
    // With `E = never`, each of these would otherwise flow into a Result
    // typed to Invalid while holding an Error at runtime.
    const caught = null as unknown
    // @ts-expect-error - may be an Error: wrap it with result()
    const a = (): Result<unknown, Invalid> => success(caught)
    const o = null as unknown as object
    // @ts-expect-error - may be an Error
    const b = (): Result<object, Invalid> => success(o)
    const x = null as unknown as number | Error
    // @ts-expect-error - may be an Error
    const c = (): Result<unknown, Invalid> => success(x)
    const ro = null as unknown as Result<number, Other>
    // @ts-expect-error - may be an Error (and would nest a Result)
    const d = (): Result<number, Invalid> => success(ro)
    // @ts-expect-error - may be an Error
    const e = (): Result<number, Invalid> => success(result(x))
    const opt = null as unknown as { id?: string }
    // @ts-expect-error - may be an Error: an all-optional object admits one
    const f = (): Result<{ id?: string }, Invalid> => success(opt)
    // A union of such a type with a primitive, null or undefined is still
    // such a type, and a plain Error fits { message }.
    const g = (x: object | undefined): Result<object | undefined, Invalid> =>
      // @ts-expect-error - may be an Error
      success(x)
    const h = (
      x: { id?: string } | undefined,
    ): Result<{ id?: string } | undefined, Invalid> =>
      // @ts-expect-error - may be an Error
      success(x)
    const i = (x: string | object): Result<string | object, Invalid> =>
      // @ts-expect-error - may be an Error
      success(x)
    const j = (x: {} | null): Result<{} | null, Invalid> =>
      // @ts-expect-error - may be an Error
      success(x)
    const k = (
      x: Record<string, unknown> | undefined,
    ): Result<Record<string, unknown> | undefined, Invalid> =>
      // @ts-expect-error - may be an Error
      success(x)
    const l = (
      x: { stack?: string } | number,
    ): Result<{ stack?: string } | number, Invalid> =>
      // @ts-expect-error - may be an Error
      success(x)
    const m = (x: { message: string }): Result<{ message: string }, Invalid> =>
      // @ts-expect-error - a plain Error fits { message: string }
      success(x)
    // …while a union whose object member a plain Error does not fit passes.
    const n = (
      x: { id: string } | undefined,
    ): Result<{ id: string } | undefined, Invalid> => success(x)
    void [a, b, c, d, e, f, g, h, i, j, k, l, m, n]
    expectTypeOf<
      NotPossiblyAnError<unknown>
    >().toEqualTypeOf<'This value may be an Error — wrap it with result(), not success()'>()
  })

  it('success() of an unresolved type parameter, or an explicit unknown, no longer compiles (Breaking)', () => {
    // An unresolved `T` cannot be judged; both compiled on 0.4.0.
    function w<T>(x: T): Result<T> {
      // @ts-expect-error - T may be an Error: cast, or wrap with result()
      return success(x)
    }
    function w2<T extends { id: string }>(x: T): Result<T, Invalid> {
      // @ts-expect-error - T may be an Error, constrained or not, type arguments or not
      return success<T, Invalid>(x)
    }
    const caught = null as unknown
    // @ts-expect-error - unknown may be an Error
    success<unknown>(caught)
    // `any` passes, as it passes every constraint.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment -- `any` is the case under test
    const loose = null as any
    success(loose)
    // The guard judges the value's type at any site, not only at a site
    // typed to a narrower error class.
    interface Config {
      a: string
      b: number
    }
    // @ts-expect-error - Breaking: an all-optional object, whatever the target
    const w3 = (p: Partial<Config>): Result<Partial<Config>> => success(p)
    // @ts-expect-error - Breaking: no target at all
    const w4 = (p: Partial<Config>) => success(p)
    // @ts-expect-error - Breaking: explicit type arguments do not bypass the guard
    const w5 = (p: Partial<Config>) => success<Partial<Config>, Error>(p)
    void [w, w2, w3, w4, w5]
    // Breaking too: failure's one-argument form and result's one-argument
    // form change their inferred phantom and error arm.
    expectTypeOf(failure<Invalid>(new Invalid('x'))).toEqualTypeOf<
      Failure<never, Invalid>
    >()
    expectTypeOf(result<number>(5)).toEqualTypeOf<Result<number, never>>()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment -- `any` is the case under test
    const anyValue = null as any
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument -- `any` is the case under test
    expectTypeOf(result<number>(anyValue)).toEqualTypeOf<
      Result<number, never>
    >()
    const nx = null as unknown as number | Invalid
    expectTypeOf(result<number | Invalid>(nx)).toEqualTypeOf<
      Result<number, Invalid>
    >()
  })

  it('result() of a nested Result flattens for primitive values and stays nested for objects', () => {
    class Game {
      constructor(readonly id: string) {}
    }
    const nested = null as unknown as Result<Result<number, Invalid>, Invalid>
    // The conservative arm drops Error for a primitive Success value, so
    // the overload's output fits the flat Result; 0.4.0 rejects this.
    const flat: Result<number, Invalid> = result(nested)
    void flat
    const nestedObj = null as unknown as Result<Result<Game, Invalid>, Invalid>
    // @ts-expect-error - an object value keeps Error in the arm
    const flatObj: Result<Game, Invalid> = result(nestedObj)
    void flatObj
  })

  it('success() stays annotation-free for domain objects, arrays, DTOs and primitives', () => {
    class Game {
      constructor(
        readonly id: string,
        readonly round: number,
      ) {}
    }
    const g = (game: Game): Result<Game, Invalid> => success(game)
    const h = (xs: readonly Game[]): Result<readonly Game[], Invalid> =>
      success(xs)
    const i = (dto: { id: string }): Result<{ id: string }, Invalid> =>
      success(dto)
    const j = (): Result<void, Invalid> => success(undefined)
    expectTypeOf(g).returns.toEqualTypeOf<Result<Game, Invalid>>()
    void [h, i, j]
    // The residual: any object type some Error subclass fits structurally
    // cannot be told from a safe object — a plain interface, a DTO, a class
    // instance without private members. Known sharp edge, on record.
    const hidden: { code: string } = new Other('x')
    const k = (): Result<{ code: string }, Invalid> => success(hidden)
    class Sneaky extends Error {
      readonly id = 'x'
      readonly round = 1
    }
    const sneaky: Game = new Sneaky()
    const l = (): Result<Game, Invalid> => success(sneaky)
    void [k, l]
    // With an explicit type argument the guard judges the argument, not the
    // value: `sub` is an Error, and `success(sub)` is rejected.
    const sub = new Other('x')
    const sameValue = (): Result<{ code: string }, Invalid> =>
      success<{ code: string }>(sub)
    // @ts-expect-error - Other is an Error
    const inferred = (): Result<{ code: string }, Invalid> => success(sub)
    void [sameValue, inferred]
    // `void` passes beside `any`, and can hide an Error: `() => Error` is
    // assignable to `() => void`.
    const fn: () => void = () => new Error('x')
    const m = (f: () => void): Result<void, Invalid> => success(f())
    void [fn, m]
  })

  it('a raw Error returned without failure() still compiles into the residual types', () => {
    // No type closes these without a cost (ADR 0001, ticket 101); each
    // compiled on 0.4.0 as well, bar `void`.
    const raw = new Error('x')
    const other = new Other('x')
    /* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-wrapper-object-types, @typescript-eslint/no-unsafe-return -- `any` and `Object` are the cases under test */
    // An object type, or an object type whose required members an Error has.
    const a = (): Result<object, Invalid> => raw
    const b = (): Result<{ name: string }, Invalid> => raw
    const c = (): Result<number | object, Invalid> => raw
    // An all-optional object with a key Error has, typed so Error's fits.
    const d = (): Result<{ name?: string }, Invalid> => raw
    const e = (): Result<Partial<{ name: string; port: number }>, Invalid> =>
      raw
    const f = (): Result<{ message?: string; id?: number }, Invalid> => raw
    // `Object`, an any-indexed object, an intersection with `object`.
    const g = (): Result<Object, Invalid> => raw
    const h = (): Result<Record<string, any>, Invalid> => raw
    const i = (): Result<{ [k: string]: any }, Invalid> => raw
    const j = (): Result<Readonly<Record<string, any>>, Invalid> => raw
    const k = (): Result<{ id?: string } & object, Invalid> => raw
    // A wrong Error subclass, a union with a residual member, and `any`.
    const l = (): Result<{ code: string }, Invalid> => other
    const m = (): Result<{ code?: string }, Invalid> => other
    const n = (): Result<number | { name?: string }, Invalid> => raw
    const o = (): Result<number | Record<string, any>, Invalid> => raw
    const p = (): Result<any, Invalid> => raw
    const q = (loose: any): Result<number, Invalid> => loose
    // `void` has an arm of its own since 2026-11-15.
    const r = (fn: () => void): Result<void, Invalid> => fn()
    const s = (fn: () => void): Result<number | void, Invalid> => fn()
    /* eslint-enable @typescript-eslint/no-explicit-any, @typescript-eslint/no-wrapper-object-types, @typescript-eslint/no-unsafe-return */
    void [a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, p, q, r, s]
    // Rejected, each for its own reason.
    // @ts-expect-error - weak-type detection on Success's optional markers
    const w = (): Result<unknown, Invalid> => raw
    // @ts-expect-error - weak-type detection on Success's optional markers
    const x = (): Result<{}, Invalid> => raw
    // @ts-expect-error - weak-type detection: no key in common with Error
    const t = (): Result<{ id?: string }, Invalid> => raw
    // @ts-expect-error - Error has no index signature
    const u = (): Result<Record<string, unknown>, Invalid> => raw
    // @ts-expect-error - the shared key `name` is a number here, a string on Error
    const v = (): Result<{ name?: number }, Invalid> => raw
    void [t, u, v, w, x]
  })

  it('rejects a plain Failure<_, Error> where Failure<_, Invalid> is expected', () => {
    const plain = null as unknown as Failure<number, Error>
    // @ts-expect-error - Error is not Invalid
    const narrow: Failure<number, Invalid> = plain
    void narrow
  })

  it('Result<Result<T>> is not assignable to Result<T>', () => {
    const nested = null as unknown as Result<Result<number>>
    // @ts-expect-error - a Result cannot nest
    const flat: Result<number> = nested
    void flat
    const nestedNarrow = null as unknown as Result<
      Result<number, Invalid>,
      Invalid
    >
    // @ts-expect-error - a Result cannot nest
    const flatNarrow: Result<number, Invalid> = nestedNarrow
    void flatNarrow
  })

  it("Success's phantom E is covariant, on 0.4.0 and now", () => {
    // What the 2026-08-04 amendment called invariance: only the widening
    // direction was ever allowed, and the narrowing one is what cost the
    // annotation when the default was `Error`.
    const narrow = null as unknown as Success<number, Invalid>
    const wide: Success<number, Error> = narrow
    void wide
    const plain = null as unknown as Success<number, Error>
    // @ts-expect-error - Error is not Invalid
    const narrowed: Success<number, Invalid> = plain
    void narrowed
  })

  it('Success<T, never> is assignable to any Result<T, E> — it carries no error', () => {
    const sure = null as unknown as Success<number, never>
    const r: Result<number, Invalid> = sure
    void r
  })
})

describe('definePrimitiveValueObject', () => {
  type Email = Branded<string, 'Email'>
  class InvalidEmail extends Error {
    readonly code = 'invalid-email' as const
  }
  it('with T named, E takes its default: partial type arguments are never inferred', () => {
    const Email = definePrimitiveValueObject<Email>(
      (value) => value as Email,
      () => new InvalidEmail('x'),
    )
    expectTypeOf(Email.from).returns.toEqualTypeOf<Result<Email, Error>>()
  })

  it('with no type arguments at all, T, P and E all infer', () => {
    const Email = definePrimitiveValueObject(
      (value: string) => value as Email,
      () => new InvalidEmail('x'),
    )
    expectTypeOf(Email.from).returns.toEqualTypeOf<
      Result<Email, InvalidEmail>
    >()
  })

  it('a handler written with failure() or result() infers E too (fails on 0.4.0)', () => {
    const E2 = definePrimitiveValueObject(
      (value: string) => value as Email,
      () => failure(new InvalidEmail('x')),
    )
    expectTypeOf(E2.from).returns.toEqualTypeOf<Result<Email, InvalidEmail>>()
    const E3 = definePrimitiveValueObject(
      (value: string) => value as Email,
      (e) =>
        result(e instanceof InvalidEmail ? e : new InvalidEmail(String(e))),
    )
    expectTypeOf(E3.from).returns.toEqualTypeOf<Result<Email, InvalidEmail>>()
  })
})

describe('what the success guard also rejects, beyond the may-be-an-Error unions', () => {
  it('rejects a class a plain Error fits structurally', () => {
    class Tag {
      constructor(readonly name: string) {}
    }
    const a = (t: Tag): Result<Tag, Invalid> =>
      // @ts-expect-error - Breaking: a plain Error has a `name: string`, so it fits Tag
      success(t)
    const b = (t: { name: string }): Result<{ name: string }, Invalid> =>
      // @ts-expect-error - Breaking: the same for the bare shape
      success(t)
    // …while the same class with a member no Error has passes.
    class Label {
      constructor(
        readonly name: string,
        readonly colour: string,
      ) {}
    }
    const c = (l: Label): Result<Label, Invalid> => success(l)
    void [a, b, c]
  })

  it('rejects an index-signature type: dictionaries and JSON types', () => {
    // The empty object fits an index signature, so the guard cannot tell it
    // from an Error. Breaking.
    const a = (d: Record<string, number>): Result<Record<string, number>> =>
      // @ts-expect-error - Breaking: Record<string, number>
      success(d)
    const b = (d: { [key: string]: unknown }) =>
      // @ts-expect-error - Breaking: a dictionary of unknowns
      success(d)
    void [a, b]
  })
})

describe('a variable seeded by an unannotated constructor call keeps the narrower type', () => {
  it('rejects a later wider assignment (Breaking)', () => {
    const wider = null as unknown as Failure<number, Invalid>
    // `failure(e)` is now `Failure<never, Invalid>`, not `Failure<unknown, Invalid>`.
    let last = failure(new Invalid('x'))
    expectTypeOf(last).toEqualTypeOf<Failure<never, Invalid>>()
    // @ts-expect-error - Breaking: annotate the variable, or seed it with failure<Invalid, number>
    last = wider
    // `result(primitive)` seeds a Result with no error arm at all.
    const five: number = 5
    let seeded = result(five)
    expectTypeOf(seeded).toEqualTypeOf<Result<number, never>>()
    // @ts-expect-error - Breaking: the seed has no error arm; 0.4.0 took this
    seeded = null as unknown as Failure<number, Invalid>
    const n = 1 as number
    let s = success(n)
    expectTypeOf(s).toEqualTypeOf<Success<number, never>>()
    // @ts-expect-error - Breaking: the seed carries no error; 0.4.0 took this
    s = null as unknown as Success<number, Invalid>
    // Annotated, both are fine.
    let ok: Result<number, Invalid> = failure(new Invalid('x'))
    void ok
    ok = success(1)
    void [last, seeded, s, ok]
  })
})

describe('catchOnly and the tryCatch class list keep their error type under the new defaults', () => {
  it('catchOnly returns a Failure<never, …> that tryCatch takes as a handler', () => {
    const handler = catchOnly(Invalid, Other)
    expectTypeOf(handler).toEqualTypeOf<
      (error: unknown) => Failure<never, Invalid | Other>
    >()
    const lifted = tryCatch((n: number) => n * 2, handler)
    expectTypeOf(lifted).toEqualTypeOf<
      (n: number) => Result<number, Invalid | Other>
    >()
    const take = (_r: Result<number, Invalid | Other>): void => undefined
    take(lifted(1))
  })

  it('the class-list shorthand infers the same Result', () => {
    const lifted = tryCatch((n: number) => n * 2, [Invalid, Other])
    expectTypeOf(lifted).toEqualTypeOf<
      (n: number) => Result<number, Invalid | Other>
    >()
    // @ts-expect-error - a plain Error is not one of the listed classes
    const narrow: Result<number, Invalid> = lifted(1)
    void narrow
  })
})

describe('result as a bare callback', () => {
  it('refuses a bare callback with an incompatible promise return type', () => {
    // @ts-expect-error - the bare factory is checked like the wrapper
    void Promise.resolve(1).then<string>(result)
    // @ts-expect-error - the wrapper checks the actual number Result
    void Promise.resolve(1).then<string>((v: number) => result(v))
  })

  it('refuses a bare callback with an incompatible error arm', () => {
    class Invalid extends Error {
      readonly code = 'invalid'
    }
    // @ts-expect-error - a plain Error is not Invalid
    const f: (e: Error) => Result<number, Invalid> = result
    // @ts-expect-error - the wrapper preserves the plain Error arm
    const wrapped: (e: Error) => Result<number, Invalid> = (e: Error) =>
      result(e)
    void [f, wrapped]
  })

  it('checks a bare callback against its declared return type', () => {
    const f: (v: number) => number = result
    // @ts-expect-error - a number Result is not a string
    const stringReturn: (v: number) => string = result
    // @ts-expect-error - the wrapper checks the incompatible string return
    const wrapped: (v: number) => string = (v: number) => result(v)
    void [f, stringReturn, wrapped]
  })

  it('keeps the value arm for a bare array callback', () => {
    expectTypeOf([1, 2].map(result)).toEqualTypeOf<Result<number, never>[]>()
  })

  it('keeps a generic error arm through an explicit-type-argument wrapper', () => {
    function lift<E extends Error>(v: number | E): Result<number, E> {
      return result<number, E>(v)
    }
    function liftBoth<T, E extends Error>(v: T | E): Result<T, E> {
      return result<T, E>(v)
    }
    void [lift, liftBoth]
  })

  it('exports the error-arm types result and Result.from are written with', () => {
    // An independent statement of the two conditionals, so that a change to
    // the public types shows here.
    type Arm<V> = V extends Error
      ? V
      : V extends string | number | boolean | bigint | symbol | null | undefined
        ? never
        : Error
    expectTypeOf<ErrorArmOf<number | Invalid>>().toEqualTypeOf<
      Arm<number | Invalid>
    >()
    expectTypeOf<ErrorArmOf<unknown>>().toEqualTypeOf<Arm<unknown>>()
    expectTypeOf<ErrorArmOf<{ code: string } | undefined>>().toEqualTypeOf<
      Arm<{ code: string } | undefined>
    >()
    expectTypeOf<ErrorArmOf<string | undefined>>().toEqualTypeOf<
      Arm<string | undefined>
    >()
    expectTypeOf<ErrorArmFor<Invalid | RangeError>>().toEqualTypeOf<
      Invalid | RangeError
    >()
    expectTypeOf<ErrorArmFor<never>>().toEqualTypeOf<never>()
    const mixed = null as unknown as number | Invalid
    expectTypeOf(result(mixed)).toEqualTypeOf<
      Result<number, ErrorArmFor<ErrorArmOf<number | Invalid>>>
    >()
  })

  it('does not accept a Result<T, E> into a variable seeded by result<T, E> in generic code (known limit)', () => {
    // The value arm is `Exclude<T, Error>`, which TypeScript leaves unresolved
    // for a generic `T`; main's explicit overload returned `Result<T, E>`.
    // Accepted by the owner as a documented break (#204); annotate the
    // variable.
    function choose<T extends number, E extends Error>(
      x: T | E,
      fallback: Result<T, E>,
    ) {
      let current = result<T, E>(x)
      const seeded = current
      // @ts-expect-error - annotate: let current: Result<T, E> = result<T, E>(x)
      current = fallback
      let annotated: Result<T, E> = result<T, E>(x)
      const first = annotated
      annotated = fallback
      return [seeded, current, first, annotated]
    }
    void choose
  })

  it('does not fit a bare result into a generic adapter with a broad declared return type (known limit)', () => {
    // Accepted by the owner as a documented break (#204).
    // @ts-expect-error - name the type argument: xs.map(result<unknown>)
    const wideMap = <T>(xs: T[]): Result<unknown, Error>[] => xs.map(result)
    const wideThen = <T>(p: Promise<T>): Promise<Result<unknown, Error>> =>
      // @ts-expect-error - name the type argument: p.then(result<unknown>)
      p.then(result)
    const wideMapNamed = <T>(xs: T[]): Result<unknown, Error>[] =>
      xs.map(result<unknown>)
    const wideThenNamed = <T>(p: Promise<T>): Promise<Result<unknown, Error>> =>
      p.then(result<unknown>)
    void [wideMap, wideThen, wideMapNamed, wideThenNamed]
  })

  it('infers the arms of a generic adapter that declares no broad return type', () => {
    const inferred = <T>(xs: T[]) => xs.map(result)
    const checked: <T>(xs: T[]) => Result<Exclude<T, Error>, ErrorArmOf<T>>[] =
      inferred
    expectTypeOf(inferred<number | Invalid>([])).toEqualTypeOf<
      Result<number, Invalid>[]
    >()
    void checked
  })

  it('does not take a union of array types as a bare map callback (known limit)', () => {
    // Accepted by the owner with the broad-return break (#204).
    // @ts-expect-error - wrap it or name the type argument
    const bare = <T, U>(xs: T[] | U[]) => xs.map(result)
    const wrapped = <T, U>(xs: T[] | U[]) => xs.map((x) => result(x))
    const named = <T, U>(xs: T[] | U[]) => xs.map(result<T | U>)
    void [bare, wrapped, named]
  })

  it('does not fit a generic contract with a broad return (Breaking)', () => {
    // Accepted by the owner with the broad-return break (#204).
    // @ts-expect-error - assign result<unknown>
    const bare: <T>(x: T) => Result<unknown, Error> = result
    const named: <T>(x: T) => Result<unknown, Error> = result<unknown>
    void [bare, named]
  })

  it('does not take a union of promise types as a bare then callback (Breaking)', () => {
    // Accepted by the owner with the union-of-arrays break (#204).
    const bare = <T, U>(p: Promise<T> | Promise<U>) =>
      // @ts-expect-error - name the type argument: p.then(result<T | U>)
      p.then(result)
    const named = <T, U>(p: Promise<T> | Promise<U>) => p.then(result<T | U>)
    void [bare, named]
  })

  it('does not fit Array.from or Promise.all into a broad declared return type (known limit)', () => {
    const from = <T>(xs: T[]): Result<unknown, Error>[] =>
      // @ts-expect-error - name the type argument: result<unknown>
      Array.from(xs, result)
    const all = <T>(xs: T[]): Promise<Result<unknown, Error>[]> =>
      // @ts-expect-error - name the type argument: result<unknown>
      // eslint-disable-next-line @typescript-eslint/await-thenable -- under test
      Promise.all(xs.map(result))
    const fromNamed = <T>(xs: T[]): Result<unknown, Error>[] =>
      Array.from(xs, result<unknown>)
    const allNamed = <T>(xs: T[]): Promise<Result<unknown, Error>[]> =>
      // eslint-disable-next-line @typescript-eslint/await-thenable -- under test
      Promise.all(xs.map(result<unknown>))
    void [from, all, fromNamed, allNamed]
  })

  it('does not chain a bare then after a wrapped one in generic code (known limit)', () => {
    const bare = <T>(p: Promise<T>) =>
      // @ts-expect-error - wrap the second too
      p.then((x) => result(x)).then(result)
    const wrapped = <T>(p: Promise<T>) =>
      p.then((x) => result(x)).then((x) => result(x))
    void [bare, wrapped]
  })

  it('does not chain a bare result after a bare result in generic code (known limit)', () => {
    // @ts-expect-error - wrap the second: .then((x) => result(x))
    const bare = <T>(p: Promise<T>) => p.then(result).then(result)
    const wrapped = <T>(p: Promise<T>) => p.then(result).then((x) => result(x))
    void [bare, wrapped]
  })

  it('does not take a nested promise of a number as a bare then callback (a limit 0.4.0 had)', () => {
    const p = null as unknown as Promise<Promise<number>>
    // @ts-expect-error - resolve it first: Promise.resolve(p).then(result)
    void p.then(result)
    expectTypeOf(Promise.resolve(p).then(result)).toEqualTypeOf<
      Promise<Result<number, never>>
    >()
  })

  it('does not take a nested promise-like of a number, or a union holding a promise of one, as a bare then callback (a limit 0.4.0 had)', () => {
    const like = null as unknown as Promise<PromiseLike<number>>
    const either = null as unknown as Promise<number | Promise<number>>
    // @ts-expect-error - resolve it first: Promise.resolve(like).then(result)
    void like.then(result)
    // @ts-expect-error - resolve it first: Promise.resolve(either).then(result)
    void either.then(result)
    expectTypeOf(Promise.resolve(like).then(result)).toEqualTypeOf<
      Promise<Result<number, never>>
    >()
    expectTypeOf(Promise.resolve(either).then(result)).toEqualTypeOf<
      Promise<Result<number, never>>
    >()
  })

  it('takes a nested promise or array of a { toString(): string } as a bare callback', () => {
    type Value = { toString(): string }
    const p = null as unknown as Promise<Promise<Value>>
    const xs = null as unknown as Value[][]
    void p.then(result)
    void xs.flatMap(result)
  })

  it('reads an instantiation expression as the direct call (Breaking)', () => {
    expectTypeOf<ReturnType<typeof result<number>>>().toEqualTypeOf<
      Result<number, never>
    >()
    expectTypeOf<ReturnType<typeof result<number, Error>>>().toEqualTypeOf<
      Result<number, Error>
    >()
  })

  it('refuses a bare flatMap callback on arrays of number arrays (a limit 0.4.0 had)', () => {
    const nested = [[1, 2], [3]]
    // @ts-expect-error - name the element type: flatMap<number | Error>(result)
    void nested.flatMap(result)
    expectTypeOf(nested.flatMap<number | Error>(result)).toEqualTypeOf<
      (number | Error)[]
    >()
  })

  it('does not fit a bare result into a generic contract naming E as the error arm (Breaking)', () => {
    // Accepted by the owner as a documented break (#204).
    type Src<E> = E & { readonly source: string }
    // @ts-expect-error - wrap it: result<never, E>(x)
    const both: <E extends Error>(x: E) => Result<E, E> = result
    // @ts-expect-error - wrap it: result<never, E>(x)
    const wide: <E extends Error>(x: E) => Result<unknown, E> = result
    // @ts-expect-error - wrap it: result<never, E>(x)
    const bareError: <E extends Error>(x: E) => E = result
    // @ts-expect-error - wrap it: result<never, E>(x)
    const marked: <E extends Error>(x: Src<E>) => Result<unknown, E> = result
    const bothNamed: <E extends Error>(x: E) => Result<E, E> = <
      E extends Error,
    >(
      x: E,
    ) => result<never, E>(x)
    const wideNamed: <E extends Error>(x: E) => Result<unknown, E> = <
      E extends Error,
    >(
      x: E,
    ) => result<never, E>(x)
    const bareErrorNamed: <E extends Error>(x: E) => E = <E extends Error>(
      x: E,
    ) => result<never, E>(x)
    const markedNamed: <E extends Error>(x: Src<E>) => Result<unknown, E> = <
      E extends Error,
    >(
      x: Src<E>,
    ) => result<never, E>(x)
    const concrete: (x: Invalid) => Result<unknown, Invalid> = result
    void [both, wide, bareError, marked, concrete]
    void [bothNamed, wideNamed, bareErrorNamed, markedNamed]
  })

  it('does not fit a result of a generic E into a declared return naming E (Breaking)', () => {
    // Accepted by the owner as a documented break (#204).
    const direct = <E extends Error>(x: E): Result<unknown, E> =>
      // @ts-expect-error - result<never, E>(x)
      result(x)
    const map = <E extends Error>(xs: E[]): Result<unknown, E>[] =>
      // @ts-expect-error - wrap it: result<never, E>(x)
      xs.map(result)
    const then = <E extends Error>(
      p: Promise<E>,
    ): Promise<Result<unknown, E>> =>
      // @ts-expect-error - wrap it: result<never, E>(x)
      p.then(result)
    const from = <E extends Error>(xs: E[]): Result<unknown, E>[] =>
      // @ts-expect-error - wrap it: result<never, E>(x)
      Array.from(xs, result)
    const all = <E extends Error>(xs: E[]): Promise<Result<unknown, E>[]> =>
      // @ts-expect-error - wrap it: result<never, E>(x)
      // eslint-disable-next-line @typescript-eslint/await-thenable -- under test
      Promise.all(xs.map(result))
    const mapArrow = <E extends Error>(xs: E[]): Result<unknown, E>[] =>
      // @ts-expect-error - result<never, E>(x)
      xs.map((x) => result(x))
    const thenArrow = <E extends Error>(
      p: Promise<E>,
    ): Promise<Result<unknown, E>> =>
      // @ts-expect-error - result<never, E>(x)
      p.then((x) => result(x))
    void [direct, map, then, from, all, mapArrow, thenArrow]
  })

  it('fits a generic E into a declared return once both type arguments are named', () => {
    const direct = <E extends Error>(x: E): Result<unknown, E> =>
      result<never, E>(x)
    const map = <E extends Error>(xs: E[]): Result<unknown, E>[] =>
      xs.map((x) => result<never, E>(x))
    const then = <E extends Error>(
      p: Promise<E>,
    ): Promise<Result<unknown, E>> => p.then((x) => result<never, E>(x))
    const from = <E extends Error>(xs: E[]): Result<unknown, E>[] =>
      Array.from(xs, (x) => result<never, E>(x))
    const all = <E extends Error>(xs: E[]): Promise<Result<unknown, E>[]> =>
      // eslint-disable-next-line @typescript-eslint/await-thenable -- under test
      Promise.all(xs.map((x) => result<never, E>(x)))
    // The same migration for shapes 0.4.0 refused too.
    const orNumber = <E extends Error>(x: number | E): Result<number, E> =>
      result<number, E>(x)
    const orNothing = <E extends Error>(
      x: undefined | E,
    ): Result<undefined, E> => result<undefined, E>(x)
    const phantom = (<T extends string>(x: T) =>
      result<T, never>(x)) satisfies <T extends string>(
      x: T,
    ) => Result<T, never>
    void [direct, map, then, from, all, orNumber, orNothing, phantom]
  })

  it('does not wrap a generic Result in another Result (Breaking)', () => {
    // The generic seeded-variable limit: `Exclude` of the inner Result drops
    // its Failure arm, which is an Error.
    type In<T> = Result<T, Invalid>
    type Out<T> = Result<In<T>, Error>
    // @ts-expect-error - declare the flat Result<T, Error>
    const contract: <T>(x: In<T>) => Out<T> = result
    const named = <T>(x: In<T>): Out<T> =>
      // @ts-expect-error - declare the flat Result<T, Error>
      result<In<T>, Error>(x)
    const inferred = <T>(x: In<T>): Out<T> =>
      // @ts-expect-error - declare the flat Result<T, Error>
      result(x)
    const excluded = <T>(x: In<T>) =>
      // @ts-expect-error - naming the Exclude does not help
      result<Exclude<In<T>, Error>, Error>(x)
    const flat = <T>(x: In<T>): Result<T, Error> => x
    const flatContract: <T>(x: In<T>) => Result<T, Error> = flat
    void [contract, named, inferred, excluded, flatContract]
  })

  it('does not fit a nullish value into a broad declared return type (Breaking)', () => {
    // Accepted by the owner with the broad-return break (#204).
    type Wide = Result<unknown, Error>
    const maybe = [1, undefined]
    // @ts-expect-error - name the type argument or the nullish type
    const contract: (x: undefined) => Wide = result
    // @ts-expect-error - name the type argument or the nullish type
    const nul: (x: null) => Wide = result
    // @ts-expect-error - name the type argument or the nullish type
    const voided: (x: void) => Wide = result
    // @ts-expect-error - name the type argument or the nullish type
    void [undefined].map<Wide>(result)
    // @ts-expect-error - name the type argument or the nullish type
    void maybe.map<Wide>(result)
    // @ts-expect-error - name the type argument or the nullish type
    void Promise.resolve(undefined).then<Wide>(result)
    const returned = (x: number | undefined): Wide =>
      // @ts-expect-error - result<unknown>(x)
      result(x)
    const named: (x: undefined) => Wide = result<unknown>
    const returnedNamed = (x: number | undefined): Wide => result<unknown>(x)
    const nullish: (x: undefined) => Result<undefined, Error> = result
    const nullNamed: (x: null) => Result<null, Error> = result
    const voidNamed: (x: void) => Result<void, Error> = result
    const orUndefined: (x: undefined) => Wide | undefined = result
    // `| undefined` covers an undefined input only.
    // @ts-expect-error - add | null
    const nullOr: (x: null) => Wide | undefined = result
    // @ts-expect-error - add | void
    const voidOr: (x: void) => Wide | undefined = result
    const orNull: (x: null) => Wide | null = result
    const orVoid: (x: void) => Wide | void = result
    void [nullOr, voidOr, orNull, orVoid]
    void [contract, nul, voided, returned]
    void [named, returnedNamed, nullish, nullNamed, voidNamed, orUndefined]
    void [undefined].map<Result<undefined, Error>>(result)
    void maybe.map<Result<number | undefined, Error>>(result)
    void Promise.resolve(undefined).then<Result<undefined, Error>>(result)
  })

  it('does not take an explicit then type argument naming a generic E (Breaking)', () => {
    // Accepted by the owner with the declared-type break (#204).
    const bare = <E extends Error>(p: Promise<E>) =>
      // @ts-expect-error - wrap it: result<never, E>(x)
      p.then<Result<never, E>>(result)
    const wrapped = <E extends Error>(p: Promise<E>) =>
      p.then<Result<never, E>>((x) => result<never, E>(x))
    void [bare, wrapped]
  })

  it('types an Error value with a never value arm (Breaking)', () => {
    expectTypeOf(result(new Invalid())).toEqualTypeOf<Failure<never, Invalid>>()
  })

  it('keeps the inferred error arm for a generic wrapper annotated with it', () => {
    type Lifted<T> = Result<Exclude<T, Error>, ErrorArmOf<T>>
    const wrapped = <T>(x: T): Lifted<T> => result(x)
    void wrapped
  })

  it('refuses one explicit type argument on a value that may be an Error (Breaking)', () => {
    const x = null as unknown as number | Invalid
    // @ts-expect-error - name the error type as well: result<number, Error>(x)
    void result<number>(x)
    expectTypeOf(result<number, Error>(x)).toEqualTypeOf<
      Result<number, Error>
    >()
  })

  it('accepts a plain Error under a narrower explicit error type (known limit)', () => {
    // Known limit, accepted by the owner (#204): the explicit pair's value
    // type drops its `Error` members, so the plain Error is typed as Invalid.
    const r: Result<number, Invalid> = result<number | Error, Invalid>(
      new Error(),
    )
    expectTypeOf(result<number | Error, Invalid>(new Error())).toEqualTypeOf<
      Result<number, Invalid>
    >()
    void r
  })

  it('infers the value and error arms for a bare callback', () => {
    class Invalid extends Error {
      readonly code = 'invalid'
    }
    const mixed = null as unknown as (number | Invalid)[]
    expectTypeOf(mixed.map(result)).toEqualTypeOf<Result<number, Invalid>[]>()
    expectTypeOf(Promise.resolve(1).then(result)).toEqualTypeOf<
      Promise<Result<number, never>>
    >()
    expectTypeOf(
      Promise.resolve(null as unknown as number | Invalid).then(result),
    ).toEqualTypeOf<Promise<Result<number, Invalid>>>()
    const x = null as unknown as number | Invalid
    expectTypeOf(result<number | Invalid, Error>(x)).toEqualTypeOf<
      Result<number, Error>
    >()
  })
})
