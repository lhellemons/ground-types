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

  it('forwards its arity without the array iterator: replaced, it changes nothing', () => {
    const proto = Object.getPrototypeOf([][Symbol.iterator]()) as {
      next: () => unknown
    }
    const originalNext = proto.next
    const originalIterator = Array.prototype[Symbol.iterator]
    const parts = { a: free.success(2), b: 3 }
    const build = vi.fn((p: { a: number; b: number }) => p.a * p.b)
    try {
      proto.next = () => ({ done: true, value: undefined })
      Array.prototype[Symbol.iterator] = function* () {
        // yields nothing
      } as (typeof Array.prototype)[typeof Symbol.iterator]
      const boxed = Result.collect(parts, build).unbox()
      const freed = free.collect(parts, build)
      expect(boxed).toBe(6)
      expect(boxed).toBe(freed)
      expect(build.mock.calls.length).toBe(2)
      expect(Result.collect(parts).unbox()).toBe(free.collect(parts))
      const refused = thrownBy(() =>
        Result.collect({ a: 1 }, undefined as never),
      )
      expect(refused).toBeInstanceOf(TypeError)
      expect((refused as Error).message).toBe(
        'collect requires its build argument to be a function',
      )
    } finally {
      proto.next = originalNext
      Array.prototype[Symbol.iterator] = originalIterator
    }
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

describe('box refuses a Result Box', () => {
  it('throws a TypeError for a Box, so a reboxed Failure is never read as a Success', () => {
    const error = invalid()
    const handed = failed(error)
    const thrown = thrownBy(() => Result.box(handed))
    expect(thrown).toBeInstanceOf(TypeError)
    expect((thrown as Error).message).toBe(
      'Result.box takes a Result, not a Result Box — chain on the Box directly',
    )
    expect(handed.unbox()).toBe(error)
  })

  it('holds a Proxy around a Box, which carries no private field, as a value, though the overload types it never', () => {
    const inner = failed()
    const aroundBox = new Proxy(inner, {})
    const held: never = Result.box(aroundBox)
    expect((held as { unbox(): unknown }).unbox()).toBe(aroundBox)
  })

  it('consults no Proxy trap: a Proxy around a Box, a function, a throwing walk and a revoked Proxy are held as values', () => {
    const aroundBox = new Proxy(ok(), {})
    const fn = () => 1
    for (const value of [aroundBox, fn, ...edgeSuccesses()]) {
      const held = Result.box(value as free.Result<unknown>).unbox()
      // Compared with `===`: formatting a revoked Proxy would throw.
      expect(held === value).toBe(true)
    }
  })
})

describe('null and an empty-message Error through every member', () => {
  const nullable = (error: Invalid) =>
    Result.box<number | null, Invalid>(free.failure(error))
  const heldNull = () => Result.box<number | null, Invalid>(null)

  it('orElse, fallback and mapError recover a Failure to null', () => {
    const error = invalid()
    expect(nullable(error).orElse(null).unbox()).toBeNull()
    const recover = vi.fn((_: Invalid) => free.success(null))
    expect(nullable(error).fallback(recover).unbox()).toBeNull()
    expect(nullable(error).mapError(recover).unbox()).toBeNull()
    expect(recover.mock.calls).toEqual([[error], [error]])
    expect(recover.mock.calls.every(([arg]) => arg === error)).toBe(true)
  })

  it('a fold on a held null runs once, receiving null, and hands back its return by identity', () => {
    const returned = { folded: true }
    const fold = vi.fn((_: null) => returned)
    expect(Result.success(null).unbox(fold)).toBe(returned)
    expect(fold.mock.calls).toEqual([[null]])
  })

  it('map, andThen, act and ifSuccess each run once on a held null or undefined, receiving it alone', () => {
    for (const value of [null, undefined]) {
      const box = Result.box<number | null | undefined, Invalid>(value)
      const fns = {
        map: vi.fn((_: unknown) => 'mapped'),
        andThen: vi.fn((_: unknown) => free.success('chained')),
        act: vi.fn((_: unknown) => 'discarded'),
        ifSuccess: vi.fn((_: unknown) => 'discarded'),
      }
      expect(box.map(fns.map).unbox()).toBe('mapped')
      expect(box.andThen(fns.andThen).unbox()).toBe('chained')
      expect(box.act(fns.act)).toBe(box)
      expect(box.ifSuccess(fns.ifSuccess)).toBe(box)
      for (const fn of Object.values(fns)) {
        expect(fn.mock.calls).toEqual([[value]])
      }
    }
  })

  it('ifFailure and mapError do not run on a held null', () => {
    const fn = vi.fn((_: Invalid) => new Other('x'))
    expect(heldNull().ifFailure(fn).mapError(fn).unbox()).toBeNull()
    expect(fn).not.toHaveBeenCalled()
  })

  it('an Error with an empty message is the same Failure through every way in and every member', () => {
    const error = new Invalid('')
    const free_ = free.failure<Invalid, number>(error)
    const holders = [
      Result.from(error),
      Result.failure(error),
      Result.box(free_),
      Result.fromMaybe(error, undefined),
      Result.collect({ part: free_ }),
      Result.attempt((take: Take<Invalid>) => take(free_)),
    ]
    for (const box of holders) {
      expect(box.unbox()).toBe(error)
    }
    const received = vi.fn((_: unknown) => 'discarded')
    const box = failed(error)
    expect(box.map((n) => n + 1).unbox()).toBe(error)
    expect(box.andThen((n) => free.success(n)).unbox()).toBe(error)
    expect(box.ifFailure(received).act(received).unbox()).toBe(error)
    expect(box.mapError((e) => e).unbox()).toBe(error)
    expect(box.result).toBe(error)
    expect(thrownBy(() => box.assertSuccess())).toBe(error)
    expect(received.mock.calls).toEqual([[error], [error]])
    expect(received.mock.calls.every(([arg]) => arg === error)).toBe(true)
  })
})

describe('callbacks run exactly once, with the exact argument', () => {
  it('a successful collect build receives the parts object itself, once', () => {
    const parts = { a: free.success(2), b: 3 }
    const build = vi.fn((p: { a: number; b: number }) => p.a * p.b)
    expect(Result.collect(parts, build).unbox()).toBe(6)
    expect(build.mock.calls.length).toBe(1)
    expect(build.mock.calls[0]?.length).toBe(1)
    expect(build.mock.calls[0]?.[0]).toBe(parts)
  })

  it('a successful attempt body receives one take function, once', () => {
    const body = vi.fn((take: Take<Invalid>) => take(free.success(2)) * 3)
    expect(Result.attempt(body).unbox()).toBe(6)
    expect(body.mock.calls.length).toBe(1)
    expect(body.mock.calls[0]?.length).toBe(1)
    expect(typeof body.mock.calls[0]?.[0]).toBe('function')
  })

  it('a successful andThen step receives the held value, once', () => {
    const user = { id: 'ada' }
    const step = vi.fn((u: { id: string }) => free.success(u.id))
    expect(Result.success(user).andThen(step).unbox()).toBe('ada')
    expect(step.mock.calls.length).toBe(1)
    expect(step.mock.calls[0]?.length).toBe(1)
    expect(step.mock.calls[0]?.[0]).toBe(user)
  })

  it('act and ifSuccess hand an unreadable-prototype value on alone, by identity', () => {
    for (const value of edgeSuccesses()) {
      const onAct = vi.fn((..._: unknown[]) => 'discarded')
      const onSuccess = vi.fn((..._: unknown[]) => 'discarded')
      Result.box(value as free.Result<unknown>)
        .act(onAct)
        .ifSuccess(onSuccess)
      for (const fn of [onAct, onSuccess]) {
        // Compared with `===`: formatting a revoked Proxy would throw.
        expect(fn.mock.calls.length === 1).toBe(true)
        expect(fn.mock.calls[0]?.length === 1).toBe(true)
        expect(fn.mock.calls[0]?.[0] === value).toBe(true)
      }
    }
  })

  it('act reads no prototype of the held value', () => {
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
    const box = Result.box(counted as free.Result<object>)
    const before = reads
    box.act(() => 'discarded')
    expect(reads - before).toBe(0)
  })
})

describe('fan-in parity on the guarded paths', () => {
  it('attempt refuses a body that returns a Promise or a plain thenable, as result/attempt does', () => {
    const bodies = [() => Promise.resolve(1), () => ({ then() {} })]
    for (const body of bodies) {
      const thrown = thrownBy(() => Result.attempt(body as never))
      expect(thrown).toBeInstanceOf(TypeError)
      expect((thrown as Error).message).toBe(
        'attempt requires its body to return a plain value, not a Promise, a thenable or a generator',
      )
    }
  })

  it('collect of a whole Error with an Error-valued cause holds that cause, and build never runs, as result/collect does', () => {
    const cause = new Other('cause')
    const whole = new Invalid('whole')
    Object.defineProperty(whole, 'cause', { value: cause, enumerable: false })
    const build = vi.fn(() => 1)
    expect(Result.collect(whole as never, build).unbox()).toBe(cause)
    expect(free.collect(whole as never, build)).toBe(cause)
    expect(build).not.toHaveBeenCalled()
  })
})

describe('thrown objects and discarded returns', () => {
  it('every member that takes a callback lets a thrown frozen plain object escape by identity', () => {
    const thrown = Object.freeze({ reason: 'not an Error' })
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

  it("the act members never read then on a callback's discarded return", () => {
    let reads = 0
    const returned = {
      get then(): undefined {
        reads += 1
        return undefined
      },
    }
    const fn = () => returned
    ok().act(fn).ifSuccess(fn)
    failed().act(fn).ifFailure(fn)
    expect(reads).toBe(0)
  })
})
