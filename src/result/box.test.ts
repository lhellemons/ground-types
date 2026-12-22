import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { Result } from './box.js'
import * as free from './index.js'
import type { Take } from './index.js'

class Invalid extends Error {
  readonly code = 'invalid' as const
}
class Other extends Error {
  readonly code = 'other' as const
}

/* Values a truthiness or `== null` check would take for a Failure. */
const falsySuccesses = [0, '', false, null, undefined, NaN]
const values = [...falsySuccesses, 5, 'x', { id: 'ada' }]

const invalid = () => new Invalid('bad')
const failed = (error: Invalid = invalid()) =>
  Result.box<number, Invalid>(free.failure(error))
const ok = (value = 21) =>
  Result.box<number, Invalid>(free.success<number, Invalid>(value))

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

describe('ways in', () => {
  it.each(values)('from(%s) holds what result() returns', (value) => {
    expect(Result.from(value).unbox()).toBe(free.result(value))
  })

  it('from holds an Error as the Failure it is', () => {
    const error = invalid()
    const box = Result.from(error)
    expect(box.unbox()).toBe(error)
    expect(box.isFailure()).toBe(true)
  })

  it('box holds the Result it is given, either case, by reference', () => {
    const user = { id: 'ada' }
    const error = invalid()
    expect(Result.box(free.success(user)).unbox()).toBe(user)
    expect(Result.box(free.failure(error)).unbox()).toBe(error)
  })

  it.each(values)('success(%s) holds the value', (value) => {
    expect(Result.success(value as never).unbox()).toBe(value)
  })

  it('failure holds the error it is given', () => {
    const error = invalid()
    expect(Result.failure(error).unbox()).toBe(error)
  })

  it('fromMaybe holds a Just as a Success, falsy ones included', () => {
    for (const value of [0, '', false, null, NaN, 5]) {
      expect(Result.fromMaybe(invalid(), value).unbox()).toBe(value)
    }
  })

  it('fromMaybe holds the error given for an explicit Nothing', () => {
    const error = invalid()
    expect(Result.fromMaybe(error, undefined).unbox()).toBe(error)
  })
})

describe('collect', () => {
  it('holds what result/collect returns without a build', () => {
    const parts = { a: free.success(1), b: 'plain' }
    expect(Result.collect(parts).unbox()).toBe(free.collect(parts))
    const error = invalid()
    const withFailure = { a: free.success(1), b: free.failure(error) }
    expect(Result.collect(withFailure).unbox()).toBe(error)
  })

  it('holds what build returns, a value or a Result, and chains on', () => {
    const parts = [free.success(2), free.success(3)] as const
    expect(
      Result.collect(parts, ([a, b]) => a * b)
        .map((n) => n + 1)
        .unbox(),
    ).toBe(7)
    const error = invalid()
    expect(
      Result.collect(parts, (): free.Result<number, Invalid> =>
        free.failure(error),
      ).unbox(),
    ).toBe(error)
  })

  it('does not run build when a part failed', () => {
    const build = vi.fn(() => 1)
    const error = invalid()
    expect(Result.collect({ a: free.failure(error) }, build).unbox()).toBe(
      error,
    )
    expect(build).not.toHaveBeenCalled()
  })

  it('forwards its arity: an explicit undefined build is refused, as result/collect refuses it', () => {
    expect(() => Result.collect({ a: 1 }, undefined as never)).toThrow(
      new TypeError('collect requires its build argument to be a function'),
    )
  })

  it('refuses an argument that is not an object, as result/collect does', () => {
    expect(() => Result.collect(null as never)).toThrow(
      new TypeError('collect requires an object of parts, a tuple or a list'),
    )
  })

  it('refuses a build that returns a promise, as result/collect does', () => {
    const deferred = (() => Promise.resolve(1)) as never
    expect(() => Result.collect({}, deferred)).toThrow(TypeError)
  })
})

describe('attempt', () => {
  it('holds the body result when no take met a Failure', () => {
    expect(
      Result.attempt((take: Take<Invalid>) => take(free.success(2)) * 3)
        .map((n) => n + 1)
        .unbox(),
    ).toBe(7)
  })

  it('holds the Failure its take met, and runs nothing after it', () => {
    const error = invalid()
    const after = vi.fn()
    expect(
      Result.attempt((take: Take<Invalid>) => {
        take(free.failure<Invalid, number>(error))
        after()
        return 1
      }).unbox(),
    ).toBe(error)
    expect(after).not.toHaveBeenCalled()
  })

  it('lets any other throw pass through, as result/attempt does', () => {
    const bug = new Other('bug')
    expect(
      thrownBy(() =>
        Result.attempt(() => {
          throw bug
        }),
      ),
    ).toBe(bug)
  })
})

describe('static guards and assert over an unboxed value', () => {
  it.each(values)(
    'isSuccess(%s) and isFailure match the free guards',
    (value) => {
      expect(Result.isSuccess(value as free.Result<unknown>)).toBe(
        free.isSuccess(value as free.Result<unknown>),
      )
      expect(Result.isFailure(value as free.Result<unknown>)).toBe(
        free.isFailure(value as free.Result<unknown>),
      )
    },
  )

  it('answer for an Error, a subclass and the edge cases as the free guards do', () => {
    for (const value of [invalid(), new RangeError('x'), ...edgeSuccesses()]) {
      expect(Result.isSuccess(value as free.Result<unknown>)).toBe(
        free.isSuccess(value as free.Result<unknown>),
      )
      expect(Result.isFailure(value as free.Result<unknown>)).toBe(
        free.isFailure(value as free.Result<unknown>),
      )
    }
  })

  it('a Box handed to the deprecated overload is a Success, never a Failure', () => {
    const box = ok()
    expect(Result.isSuccess(box)).toBe(true)
    expect(Result.isFailure(box)).toBe(false)
  })

  it('assertSuccess returns a Success, falsy ones included', () => {
    for (const value of falsySuccesses) {
      expect(Result.assertSuccess(value)).toBe(value)
    }
  })

  it('assertSuccess throws the Failure itself', () => {
    const error = invalid()
    expect(thrownBy(() => Result.assertSuccess(error))).toBe(error)
  })
})

describe('instance predicates and assert', () => {
  it.each(values)('answer for the held %s', (value) => {
    const box = Result.from(value)
    expect(box.isSuccess()).toBe(true)
    expect(box.isFailure()).toBe(false)
  })

  it('answer for a held Failure', () => {
    expect(failed().isSuccess()).toBe(false)
    expect(failed().isFailure()).toBe(true)
  })

  it('answer for the edge cases as the free guards do', () => {
    for (const value of edgeSuccesses()) {
      const box = Result.box(value as free.Result<unknown>)
      expect(box.isSuccess()).toBe(true)
      expect(box.isFailure()).toBe(false)
    }
  })

  it('assertSuccess passes a Success on, and throws a held Failure itself', () => {
    expect(ok(0).assertSuccess().unbox()).toBe(0)
    const error = invalid()
    expect(thrownBy(() => failed(error).assertSuccess())).toBe(error)
  })
})

describe('map, andThen and mapError', () => {
  it('map applies fn to a held Success and boxes its return', () => {
    const fn = vi.fn((n: number) => n * 2)
    expect(ok().map(fn).unbox()).toBe(42)
    expect(fn.mock.calls).toEqual([[21]])
  })

  it.each(falsySuccesses)('map runs on the Success %s', (value) => {
    const fn = vi.fn((_: unknown) => 'ran')
    expect(
      Result.box<unknown, Invalid>(value as never)
        .map(fn)
        .unbox(),
    ).toBe('ran')
    expect(fn.mock.calls).toEqual([[value]])
  })

  it('map and andThen pass a held Failure through without running fn', () => {
    const error = invalid()
    const fn = vi.fn((n: number) => n * 2)
    expect(failed(error).map(fn).unbox()).toBe(error)
    expect(failed(error).andThen(fn).unbox()).toBe(error)
    expect(fn).not.toHaveBeenCalled()
  })

  it("andThen holds fn's Success or fn's Failure, unnested", () => {
    const other = new Other('odd')
    const halve = (n: number): free.Result<number, Other> =>
      n % 2 === 0 ? free.success(n / 2) : free.failure(other)
    expect(ok(10).andThen(halve).unbox()).toBe(5)
    expect(ok(3).andThen(halve).unbox()).toBe(other)
  })

  it('mapError translates a held Failure, and may recover', () => {
    const error = invalid()
    const other = new Other('translated')
    const translate = vi.fn((_: Invalid) => other)
    expect(failed(error).mapError(translate).unbox()).toBe(other)
    expect(translate.mock.calls).toEqual([[error]])
    expect(
      failed(error)
        .mapError(() => free.success(0))
        .unbox(),
    ).toBe(0)
  })

  it('mapError passes a held Success through without running fn', () => {
    const fn = vi.fn(() => new Other('x'))
    expect(ok().mapError(fn).unbox()).toBe(21)
    expect(fn).not.toHaveBeenCalled()
  })

  it('leaves the Box it was called on as it was', () => {
    const box = ok()
    expect(box.map((n) => n * 2).unbox()).toBe(42)
    expect(box.unbox()).toBe(21)
  })
})

describe('recovery', () => {
  it('orElse substitutes for a Failure only, never for a falsy Success', () => {
    expect(failed().orElse(7).unbox()).toBe(7)
    for (const value of falsySuccesses) {
      expect(
        Result.box<string | number | boolean | null | undefined, Invalid>(
          value as never,
        )
          .orElse('default')
          .unbox(),
      ).toBe(value)
    }
  })

  it('fallback runs fn with the Failure, for a Failure only', () => {
    const fn = vi.fn((_: Invalid) => free.success(7))
    expect(ok(0).fallback(fn).unbox()).toBe(0)
    expect(fn).not.toHaveBeenCalled()
    const error = invalid()
    expect(failed(error).fallback(fn).unbox()).toBe(7)
    expect(fn.mock.calls).toEqual([[error]])
  })
})

describe('act, ifSuccess and ifFailure', () => {
  it('act runs fn on the held value, either case, and returns this Box', () => {
    const fn = vi.fn((_: unknown) => 'discarded')
    const error = invalid()
    const success = ok(1)
    const failure = failed(error)
    expect(success.act(fn)).toBe(success)
    expect(failure.act(fn)).toBe(failure)
    expect(fn.mock.calls).toEqual([[1], [error]])
    expect(success.unbox()).toBe(1)
  })

  it('ifSuccess runs fn on a held Success only, and returns this Box', () => {
    const fn = vi.fn((_: number) => 'discarded')
    const success = ok(0)
    const failure = failed()
    expect(success.ifSuccess(fn)).toBe(success)
    expect(failure.ifSuccess(fn)).toBe(failure)
    expect(fn.mock.calls).toEqual([[0]])
  })

  it('ifFailure runs fn on a held Failure only, receiving the error, and returns this Box', () => {
    const fn = vi.fn((_: Invalid) => 'discarded')
    const error = invalid()
    const success = ok(0)
    const failure = failed(error)
    expect(success.ifFailure(fn)).toBe(success)
    expect(fn).not.toHaveBeenCalled()
    expect(failure.ifFailure(fn)).toBe(failure)
    expect(fn.mock.calls).toEqual([[error]])
  })

  it('ifSuccess and ifFailure judge the edge cases as isSuccess does', () => {
    for (const value of edgeSuccesses()) {
      const onSuccess = vi.fn((_: unknown) => 'discarded')
      const onFailure = vi.fn((_: unknown) => 'discarded')
      Result.box(value as free.Result<unknown>)
        .ifSuccess(onSuccess)
        .ifFailure(onFailure)
      expect(onSuccess.mock.calls.length === 1).toBe(true)
      expect(onFailure.mock.calls.length === 0).toBe(true)
    }
  })
})

describe('callbacks that throw', () => {
  it('every member that takes a callback lets the exact object thrown escape', () => {
    const thrown = new RangeError('boom')
    const boom = (): never => {
      throw thrown
    }
    const runs = [
      () => ok().map(boom),
      () => ok().andThen(boom),
      () => failed().mapError(boom),
      () => failed().fallback(boom),
      () => ok().act(boom),
      () => ok().ifSuccess(boom),
      () => failed().ifFailure(boom),
      () => ok().unbox(boom),
      () => Result.collect({}, boom),
      () => Result.attempt(boom),
    ]
    for (const run of runs) {
      expect(thrownBy(run)).toBe(thrown)
    }
  })
})

describe('terminals', () => {
  it('unbox() and .result hand back the held value by reference', () => {
    const user = { id: 'ada' }
    const box = Result.success(user)
    expect(box.unbox()).toBe(user)
    expect(box.result).toBe(user)
    const error = invalid()
    expect(failed(error).result).toBe(error)
  })

  it('unbox(fn) folds the held value, either case', () => {
    expect(ok().unbox((r) => (free.isSuccess(r) ? r * 2 : -1))).toBe(42)
    expect(failed().unbox((r) => (free.isFailure(r) ? r.code : ''))).toBe(
      'invalid',
    )
  })

  it.each([undefined, null, Promise.resolve(1)])(
    'unbox(fn) hands back what fn returns: %s',
    (returned) => {
      expect(ok().unbox(() => returned)).toBe(returned)
    },
  )

  it('decides by arity: unbox(undefined) is a fold, and throws a TypeError', () => {
    const unbox = ok().unbox.bind(ok()) as (fn: undefined) => unknown
    expect(() => unbox(undefined)).toThrow(TypeError)
  })
})
