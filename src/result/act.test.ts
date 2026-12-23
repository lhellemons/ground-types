import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { act, ifFailure, ifSuccess } from './act.js'
import { failure, map, success } from './index.js'
import type { Result } from './index.js'
import { pipe } from '../fn/index.js'

class Invalid extends Error {
  readonly code = 'invalid' as const
}

/* Values a truthiness or `== null` check would take for a Failure. */
const falsySuccesses = [0, '', false, null, undefined, NaN]

/* Values the `internal/is-error` guard counts as a Success though an `Error`
   check by shape or by `instanceof` in another realm might not. */
function edgeSuccesses(): readonly unknown[] {
  const throwingWalk = new Proxy(
    {},
    {
      getPrototypeOf(): never {
        throw new RangeError('trap')
      },
    },
  )
  const revoked = Proxy.revocable({}, {})
  revoked.revoke()
  return [
    throwingWalk,
    revoked.proxy,
    { name: 'Error', message: 'invalid' },
    runInNewContext("new TypeError('bad')"),
  ]
}

/* What `run` throws, for checks on the thrown object itself. */
function thrownBy(run: () => unknown): unknown {
  try {
    run()
  } catch (thrown) {
    return thrown
  }
  throw new Error('expected run to throw')
}

describe('act', () => {
  it('runs fn on a Success and hands the same value back, discarding the return', () => {
    const user = { id: 'ada' }
    const fn = vi.fn(() => 'discarded')
    expect(act(fn, success(user))).toBe(user)
    expect(fn.mock.calls).toEqual([[user]])
  })

  it('runs fn on a Failure and hands the same error back', () => {
    const error = new Invalid('bad')
    const fn = vi.fn(() => 'discarded')
    expect(act(fn, failure(error))).toBe(error)
    expect(fn.mock.calls).toEqual([[error]])
  })

  it('runs fn on an explicit undefined Success rather than returning the Mapper', () => {
    const fn = vi.fn(() => 'discarded')
    expect(act(fn, success(undefined))).toBeUndefined()
    expect(fn.mock.calls).toEqual([[undefined]])
  })

  it('omitting the value defers: fn runs once per application, not before', () => {
    const fn = vi.fn((_: unknown) => 'discarded')
    const acting = act(fn)
    expect(fn).not.toHaveBeenCalled()
    const error = new Invalid('bad')
    expect(acting(success(1))).toBe(1)
    expect(acting(failure(error))).toBe(error)
    expect(acting(undefined)).toBeUndefined()
    expect(fn.mock.calls).toEqual([[1], [error], [undefined]])
  })

  it('applies a callback over a Result of a Maybe to such a Result', () => {
    const seen: unknown[] = []
    const acting = act((r: Result<number | undefined, Invalid>) => seen.push(r))
    const missing: Result<number | undefined, Invalid> = success(undefined)
    expect(acting(missing)).toBeUndefined()
    expect(acting(success(1))).toBe(1)
    expect(seen).toEqual([undefined, 1])
  })
})

describe('ifSuccess', () => {
  it('runs fn on a Success and hands the same value back, discarding the return', () => {
    const user = { id: 'ada' }
    const fn = vi.fn((_: { id: string }) => 'discarded')
    expect(ifSuccess(fn, success(user))).toBe(user)
    expect(fn.mock.calls).toEqual([[user]])
  })

  it.each(falsySuccesses)('counts %s as a Success', (value) => {
    const fn = vi.fn((_: unknown) => 'discarded')
    expect(ifSuccess(fn, value as never)).toBe(value)
    expect(fn.mock.calls).toEqual([[value]])
  })

  it('passes a Failure through without running fn', () => {
    const error = new Invalid('bad')
    const fn = vi.fn((_: number) => 'discarded')
    expect(ifSuccess(fn, failure<Invalid, number>(error))).toBe(error)
    expect(fn).not.toHaveBeenCalled()
  })

  it('counts what isSuccess counts as a Success, by the prototype chain', () => {
    for (const value of edgeSuccesses()) {
      const fn = vi.fn((..._: unknown[]) => 'discarded')
      // Compared with `===`: formatting a revoked Proxy would throw.
      expect(ifSuccess(fn, value as never) === value).toBe(true)
      expect(
        fn.mock.calls.length === 1 &&
          fn.mock.calls[0]?.length === 1 &&
          fn.mock.calls[0][0] === value,
      ).toBe(true)
    }
  })

  it('counts an object with Error.prototype on its chain as a Failure', () => {
    const inherits = Object.create(Error.prototype) as Error
    const fn = vi.fn((_: unknown) => 'discarded')
    expect(ifSuccess(fn, inherits as never)).toBe(inherits)
    expect(fn).not.toHaveBeenCalled()
  })

  it('omitting the value defers', () => {
    const fn = vi.fn((_: number) => 'discarded')
    const acting = ifSuccess(fn)
    const error = new Invalid('bad')
    expect(acting(success(1))).toBe(1)
    expect(acting(failure<Invalid, number>(error))).toBe(error)
    expect(fn.mock.calls).toEqual([[1]])
  })
})

describe('ifFailure', () => {
  it('runs fn on a Failure, receiving the error, and hands it back', () => {
    const error = new Invalid('bad')
    const fn = vi.fn((_: Invalid) => 'discarded')
    expect(ifFailure(fn, failure(error))).toBe(error)
    expect(fn.mock.calls).toEqual([[error]])
  })

  it.each(falsySuccesses)(
    'passes the Success %s through without running fn',
    (value) => {
      const fn = vi.fn((_: Error) => 'discarded')
      expect(ifFailure(fn, value as never)).toBe(value)
      expect(fn).not.toHaveBeenCalled()
    },
  )

  it('passes what isFailure does not count as a Failure through', () => {
    for (const value of edgeSuccesses()) {
      const fn = vi.fn((_: Error) => 'discarded')
      expect(ifFailure(fn, value as never) === value).toBe(true)
      expect(fn.mock.calls.length === 0).toBe(true)
    }
  })

  it('consults no Symbol.hasInstance hook', () => {
    const hook = vi.fn(() => true)
    Object.defineProperty(Error, Symbol.hasInstance, {
      value: hook,
      configurable: true,
    })
    try {
      const fn = vi.fn((_: Error) => 'discarded')
      const passed = ifFailure(fn, success(5))
      expect(passed === 5).toBe(true)
      expect(fn.mock.calls.length === 0).toBe(true)
      expect(hook.mock.calls.length === 0).toBe(true)
    } finally {
      // Error has no own hook; deleting ours restores the inherited one.
      delete (Error as { [Symbol.hasInstance]?: unknown })[Symbol.hasInstance]
    }
  })

  it('omitting the value defers', () => {
    const fn = vi.fn((_: Invalid) => 'discarded')
    const acting = ifFailure(fn)
    const error = new Invalid('bad')
    expect(acting(success(1))).toBe(1)
    expect(fn).not.toHaveBeenCalled()
    expect(acting(failure(error))).toBe(error)
    expect(fn.mock.calls).toEqual([[error]])
  })
})

describe('the family', () => {
  it('chains through pipe, each step passing the value on', () => {
    const seen: unknown[] = []
    const run = (value: Result<number, Invalid>) =>
      pipe(
        value,
        act((v) => seen.push(['act', v])),
        ifSuccess((v: number) => seen.push(['ifSuccess', v])),
        ifFailure((e: Invalid) => seen.push(['ifFailure', e.code])),
        map((n: number) => n * 2),
      )
    const error = new Invalid('bad')
    expect(run(success(21))).toBe(42)
    expect(run(failure(error))).toBe(error)
    expect(seen).toEqual([
      ['act', 21],
      ['ifSuccess', 21],
      ['act', error],
      ['ifFailure', 'invalid'],
    ])
  })

  it('lets the exact object thrown by fn escape, an Error or a frozen plain object', () => {
    for (const thrown of [
      new RangeError('boom'),
      Object.freeze({ reason: 'not an Error' }),
    ]) {
      const boom = () => {
        throw thrown
      }
      const runs = [
        () => act(boom, success(1)),
        () => act(boom)(success(1)),
        () => ifSuccess(boom, success(1)),
        () => ifSuccess(boom)(success(1)),
        () => ifFailure(boom, failure(new Invalid('bad'))),
        () => ifFailure(boom)(failure(new Invalid('bad'))),
      ]
      for (const run of runs) {
        expect(thrownBy(run)).toBe(thrown)
      }
    }
  })

  it("never reads then on fn's discarded return", () => {
    let reads = 0
    const returned = {
      get then(): undefined {
        reads += 1
        return undefined
      },
    }
    const fn = () => returned
    act(fn, success(1))
    act(fn)(success(1))
    ifSuccess(fn, success(1))
    ifSuccess(fn)(success(1))
    ifFailure(fn, failure(new Invalid('bad')))
    ifFailure(fn)(failure(new Invalid('bad')))
    expect(reads).toBe(0)
  })

  it('act reads no prototype of the value', () => {
    let reads = 0
    const counted = new Proxy(
      {},
      {
        getPrototypeOf() {
          reads += 1
          return Object.prototype
        },
      },
    )
    const fn = vi.fn((_: unknown) => 'discarded')
    expect(act(fn, counted as Result<object>)).toBe(counted)
    expect(act(fn)(counted)).toBe(counted)
    expect(reads).toBe(0)
    expect(fn.mock.calls.length).toBe(2)
  })

  it('discards a promise fn returns, without awaiting it', () => {
    const fn = vi.fn((_: unknown) => Promise.resolve('later'))
    expect(act(fn as never, success(1))).toBe(1)
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
