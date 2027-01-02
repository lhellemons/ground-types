import { describe, expectTypeOf, it } from 'vitest'
import { catchOnly, isFailure, tryCatch } from './index.js'
import type { Result } from './index.js'
import { abortable, resultify as resultifyCall } from '../call/index.js'
import type { AsyncCall } from '../call/index.js'
import { fail, resultify } from '../promise/index.js'

/**
 * Pins how the three lifts type an `Error` that the lifted function returns
 * or the lifted promise resolves with: it is a `Failure` at run time, so it
 * joins the error type beside the handler's (#234, ADR 0001's 2026-12-29
 * amendment).
 */

declare class Invalid extends Error {
  readonly tag: 'invalid'
}
declare class Handled extends Error {
  readonly tag: 'handled'
}
declare const handler: <T>(reason: unknown) => Result<T, Handled>
declare const onRaw: (reason: unknown) => Result<number | Invalid, Handled>

declare const raw: (s: string) => number | Invalid
declare const parse: (s: string) => Result<number, Invalid>

describe('tryCatch', () => {
  it('adds a returned Error to the error type, with a handler', () => {
    expectTypeOf(tryCatch(raw, () => null as unknown as Handled)).toEqualTypeOf<
      (s: string) => Result<number | Invalid, Handled | Invalid>
    >()
  })

  it('adds the Failure of a returned Result, under its own type', () => {
    const outcome = tryCatch(parse, () => null as unknown as Handled)('7')
    if (isFailure(outcome)) {
      expectTypeOf(outcome.tag).toEqualTypeOf<'invalid' | 'handled'>()
    }
  })

  it('adds it with a class list and with catchOnly', () => {
    expectTypeOf(tryCatch(raw, [Handled])).toEqualTypeOf<
      (s: string) => Result<number | Invalid, Handled | Invalid>
    >()
    expectTypeOf(tryCatch(raw, catchOnly(Handled))).toEqualTypeOf<
      (s: string) => Result<number | Invalid, Handled | Invalid>
    >()
  })

  it('without a handler, stays a plain Error', () => {
    expectTypeOf(tryCatch(raw)).toEqualTypeOf<
      (s: string) => Result<number | Invalid, Error>
    >()
  })

  it('adds nothing for a function that returns no Error', () => {
    const count = null as unknown as (s: string) => number
    expectTypeOf(
      tryCatch(count, () => null as unknown as Handled),
    ).toEqualTypeOf<(s: string) => Result<number, Handled>>()
  })

  it('adds nothing for a wide return, which can still hide one', () => {
    const wide = null as unknown as (s: string) => object
    expectTypeOf(
      tryCatch(wide, () => null as unknown as Handled),
    ).toEqualTypeOf<(s: string) => Result<object, Handled>>()
  })

  it('a return of any stays any, as any Result of any is', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the case
    const loose = null as unknown as (s: string) => any
    const lifted = tryCatch(loose, handler<number>)
    expectTypeOf(lifted('7')).toBeAny()
  })
})

describe('promise/resultify', () => {
  it('adds an Error the promise may resolve with', () => {
    const promise = null as unknown as Promise<number | Invalid>
    expectTypeOf(resultify(onRaw, promise)).toEqualTypeOf<
      Promise<Result<number | Invalid, Handled | Invalid>>
    >()
    expectTypeOf(resultify(onRaw)(promise)).toEqualTypeOf<
      Promise<Result<number | Invalid, Handled | Invalid>>
    >()
  })

  it('adds nothing for a promise of no Error', () => {
    const plain = null as unknown as Promise<number>
    expectTypeOf(resultify(handler<number>, plain)).toEqualTypeOf<
      Promise<Result<number, Handled>>
    >()
  })
})

describe('call/resultify', () => {
  it('adds an Error the Call returns or resolves with', () => {
    const call = null as unknown as (s: string) => Promise<number | Invalid>
    expectTypeOf(resultifyCall(onRaw, call)).toEqualTypeOf<
      AsyncCall<Result<number | Invalid, Handled | Invalid>, string>
    >()
  })
})

describe('generic wrappers', () => {
  it('compile over an unresolved type, and resolve at the call site', () => {
    const wrap = <O, E extends Error>(
      promise: Promise<O>,
      onRejected: (reason: unknown) => Result<O, E>,
    ) => resultify(onRejected, promise)
    const promise = null as unknown as Promise<number | Invalid>
    expectTypeOf(wrap(promise, onRaw)).toEqualTypeOf<
      Promise<Result<number | Invalid, Handled | Invalid>>
    >()
  })
})

describe('a handler wider than what the function returns', () => {
  const wide = null as unknown as (reason: unknown) => Result<unknown, Handled>

  it('does not hide the Error', () => {
    const text = null as unknown as () => string | Invalid
    const invalid = null as unknown as () => Invalid
    const promise = null as unknown as Promise<Invalid>
    type Outcome = Result<unknown, Handled | Invalid>
    expectTypeOf(tryCatch(text, wide)()).toEqualTypeOf<Outcome>()
    expectTypeOf(resultify(wide, promise)).toEqualTypeOf<Promise<Outcome>>()
    expectTypeOf(resultify(wide)(promise)).toEqualTypeOf<Promise<Outcome>>()
    expectTypeOf(resultifyCall(wide, invalid)()).toEqualTypeOf<
      Promise<Outcome>
    >()
    expectTypeOf(resultifyCall(wide)(invalid)()).toEqualTypeOf<
      Promise<Outcome>
    >()
  })
})

describe('the other forms', () => {
  it('a class list with a private constructor', () => {
    class Sealed extends Error {
      readonly tag = 'sealed'
      private constructor() {
        super()
      }
    }
    expectTypeOf(tryCatch(raw, [Sealed])).toEqualTypeOf<
      (s: string) => Result<number | Invalid, Sealed | Invalid>
    >()
  })

  it('an optional input stays optional through the free lifts', () => {
    const read = null as unknown as (s?: string) => string | undefined
    const lifted = resultifyCall(fail, read)
    void [lifted(), lifted('a'), abortable(read)(), abortable(read)('a')]
    // @ts-expect-error — a string, or nothing
    void lifted(1)
    const required = null as unknown as (s: string) => string
    // @ts-expect-error — a required input stays required
    void abortable(required)()
    // @ts-expect-error — through resultify too
    void resultifyCall(fail, required)()
  })
})
