import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { Maybe } from './box.js'
import * as free from './index.js'
import { failure, isSuccess, success } from '../result/index.js'
import type { Result } from '../result/index.js'

/* Values a truthiness or `== null` check would take for a Nothing. */
const falsyJusts = [0, '', false, null, NaN]
const inputs = [...falsyJusts, 5, 'x', { name: 'Ada' }, undefined]

const absent = () => Maybe.nothing<number>()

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
  it.each(inputs)('from(%s) holds what maybe() returns', (value) => {
    expect(Maybe.from(value).unbox()).toBe(free.maybe(value))
  })

  it('from keeps the reference it was given', () => {
    const user = { name: 'Ada' }
    expect(Maybe.from(user).unbox()).toBe(user)
  })

  it.each(inputs)(
    'fromNullable(%s) holds what maybe/fromNullable returns',
    (value) => {
      expect(Maybe.fromNullable(value).unbox()).toBe(free.fromNullable(value))
    },
  )

  it('fromNullable folds null into Nothing, where from keeps it as a Just', () => {
    expect(Maybe.fromNullable(null).isNothing()).toBe(true)
    expect(Maybe.from(null).isJust()).toBe(true)
  })

  it.each(falsyJusts)('just(%s) holds the value', (value) => {
    expect(Maybe.just(value).unbox()).toBe(value)
  })

  it('nothing() holds undefined', () => {
    expect(absent().unbox()).toBeUndefined()
  })
})

describe('fromResult', () => {
  it('holds the value of a Success', () => {
    expect(Maybe.fromResult(success(5)).unbox()).toBe(5)
  })

  it('discards the error of a Failure, subclasses included', () => {
    expect(Maybe.fromResult(failure(new Error('bad'))).unbox()).toBeUndefined()
    expect(
      Maybe.fromResult(failure(new RangeError('bad'))).unbox(),
    ).toBeUndefined()
  })

  it('answers as the free bridge does where the Error check is an edge case', () => {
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
    const errorShaped = { name: 'Error', message: 'invalid' }
    const inherits = Object.create(Error.prototype) as Error
    const foreign = runInNewContext("new TypeError('bad')")
    const justs = [throwingWalk, revoked.proxy, errorShaped, foreign]
    for (const value of justs) {
      // Compared with `===`: formatting a revoked Proxy would throw.
      expect(Maybe.fromResult(value as never).unbox() === value).toBe(true)
      expect(free.fromResult(value as never) === value).toBe(true)
    }
    expect(Maybe.fromResult(inherits as never).unbox()).toBeUndefined()
    expect(free.fromResult(inherits as never)).toBeUndefined()
  })

  it('holds a plain Error-shaped object, which failure takes, as a Just', () => {
    const invalid = { name: 'Error', message: 'invalid' }
    const failed: Result<number, typeof invalid> = failure(invalid)
    expect(isSuccess(failed)).toBe(true)
    expect(free.fromResult(failed)).toBe(invalid)
    expect(Maybe.fromResult(failed).unbox()).toBe(invalid)
  })

  it('consults no Symbol.hasInstance hook', () => {
    const hook = vi.fn(() => true)
    Object.defineProperty(Error, Symbol.hasInstance, {
      value: hook,
      configurable: true,
    })
    try {
      const held = Maybe.fromResult(success(5)).unbox()
      expect(held === 5).toBe(true)
      expect(hook.mock.calls.length === 0).toBe(true)
    } finally {
      // Error has no own hook; deleting ours restores the inherited one.
      delete (Error as { [Symbol.hasInstance]?: unknown })[Symbol.hasInstance]
    }
  })
})

describe('static guards and assert over an unboxed value', () => {
  it.each(inputs)('isJust(%s) and isNothing match the free guards', (value) => {
    expect(Maybe.isJust(value)).toBe(free.isJust(value))
    expect(Maybe.isNothing(value)).toBe(free.isNothing(value))
    expect(Maybe.isJust(value)).toBe(value !== undefined)
    expect(Maybe.isNothing(value)).toBe(value === undefined)
  })

  it('assertJust returns a Just, null and other falsy ones included', () => {
    for (const value of falsyJusts) {
      expect(Maybe.assertJust(value)).toBe(value)
    }
  })

  it('assertJust throws the message given, or the free default', () => {
    expect(() =>
      Maybe.assertJust(undefined as number | undefined, 'boom'),
    ).toThrow(new Error('boom'))
    expect(() => Maybe.assertJust(undefined as number | undefined)).toThrow(
      new Error('expected Just, got Nothing'),
    )
  })

  it('assertJust keeps an empty message', () => {
    const missing = undefined as number | undefined
    const thrown = thrownBy(() => Maybe.assertJust(missing, ''))
    expect((thrown as Error).message).toBe('')
  })
})

describe('map and andThen', () => {
  describe.each(['map', 'andThen'] as const)('%s', (member) => {
    it('applies fn to a held Just and boxes its return', () => {
      const fn = vi.fn((n: number) => n * 2)
      expect(Maybe.from(21)[member](fn).unbox()).toBe(42)
      expect(fn.mock.calls).toEqual([[21]])
    })

    it.each(falsyJusts)('runs on the Just %s', (value) => {
      const fn = vi.fn((_: unknown) => 'ran')
      const box = Maybe.just<unknown>(value)
      expect(box[member](fn).unbox()).toBe('ran')
      expect(fn.mock.calls).toEqual([[value]])
    })

    it('keeps a null that fn returns, as a Just', () => {
      const box = Maybe.from(21)[member](() => null)
      expect(box.unbox()).toBeNull()
      expect(box.isJust()).toBe(true)
    })

    it('passes a held Nothing through without running fn', () => {
      const fn = vi.fn((n: number) => n * 2)
      expect(absent()[member](fn).unbox()).toBeUndefined()
      expect(fn).not.toHaveBeenCalled()
    })

    it('holds a Nothing when fn returns one, unnested', () => {
      const halveIfEven = (n: number) =>
        n % 2 === 0 ? free.maybe(n / 2) : free.nothing<number>()
      expect(Maybe.from(10)[member](halveIfEven).unbox()).toBe(5)
      expect(Maybe.from(3)[member](halveIfEven).isNothing()).toBe(true)
    })

    it('leaves the Box it was called on as it was', () => {
      const box = Maybe.from(21)
      expect(box[member]((n) => n * 2).unbox()).toBe(42)
      expect(box.unbox()).toBe(21)
    })
  })
})

describe('recovery', () => {
  it('orElse substitutes for a Nothing only, never for a falsy Just', () => {
    expect(absent().orElse(7).unbox()).toBe(7)
    for (const value of falsyJusts) {
      expect(Maybe.from<unknown>(value).orElse('default').unbox()).toBe(value)
    }
  })

  it('fallback runs fn for a Nothing only', () => {
    const fn = vi.fn(() => 7)
    expect(Maybe.from<number>(0).fallback(fn).unbox()).toBe(0)
    expect(fn).not.toHaveBeenCalled()
    expect(Maybe.from<number | null>(null).fallback(fn).unbox()).toBeNull()
    expect(fn).not.toHaveBeenCalled()
    expect(absent().fallback(fn).unbox()).toBe(7)
    expect(fn.mock.calls).toEqual([[]])
  })

  it('both take null as the recovery value, and hold it as null', () => {
    const missing = Maybe.nothing<string | null>()
    expect(missing.orElse(null).unbox()).toBeNull()
    expect(missing.fallback(() => null).unbox()).toBeNull()
  })

  it('assertJust passes a Just on, null and other falsy ones included', () => {
    for (const value of falsyJusts) {
      expect(Maybe.from(value).assertJust('boom').unbox()).toBe(value)
    }
  })

  it('assertJust throws the message given, or the free default', () => {
    expect(() => absent().assertJust('boom')).toThrow(new Error('boom'))
    expect(() => absent().assertJust()).toThrow(
      new Error('expected Just, got Nothing'),
    )
  })

  it('assertJust keeps an empty message', () => {
    const thrown = thrownBy(() => absent().assertJust(''))
    expect((thrown as Error).message).toBe('')
  })
})

describe('instance predicates', () => {
  it.each(inputs)('answer for the held %s', (value) => {
    const box = Maybe.from(value)
    expect(box.isJust()).toBe(value !== undefined)
    expect(box.isNothing()).toBe(value === undefined)
  })
})

describe('act, ifJust and ifNothing', () => {
  it('act runs fn on the held value, either case, and returns this Box', () => {
    const fn = vi.fn((_: number | undefined) => 'discarded')
    const present = Maybe.from<number>(1)
    const missing = absent()
    expect(present.act(fn)).toBe(present)
    expect(missing.act(fn)).toBe(missing)
    expect(fn.mock.calls).toEqual([[1], [undefined]])
    expect(present.unbox()).toBe(1)
  })

  it('ifJust runs fn on a held Just only, and returns this Box', () => {
    const fn = vi.fn((_: number) => 'discarded')
    const present = Maybe.from<number>(0)
    const missing = absent()
    expect(present.ifJust(fn)).toBe(present)
    expect(missing.ifJust(fn)).toBe(missing)
    expect(fn.mock.calls).toEqual([[0]])
  })

  it('ifNothing runs fn, with no argument, on a held Nothing only, and returns this Box', () => {
    const fn = vi.fn(() => 'discarded')
    const present = Maybe.from<number>(0)
    const missing = absent()
    expect(present.ifNothing(fn)).toBe(present)
    expect(fn).not.toHaveBeenCalled()
    expect(missing.ifNothing(fn)).toBe(missing)
    expect(fn.mock.calls).toEqual([[]])
  })

  it('all three treat a held null as a Just', () => {
    const onAct = vi.fn((_: unknown) => 'discarded')
    const onJust = vi.fn((_: unknown) => 'discarded')
    const onNothing = vi.fn(() => 'discarded')
    const box = Maybe.from(null)
    expect(box.act(onAct).ifJust(onJust).ifNothing(onNothing)).toBe(box)
    expect(onAct.mock.calls).toEqual([[null]])
    expect(onJust.mock.calls).toEqual([[null]])
    expect(onNothing.mock.calls).toEqual([])
  })
})

describe('terminals', () => {
  it.each(inputs)('unbox() and .value hand back the held %s', (value) => {
    expect(Maybe.from(value).unbox()).toBe(value)
    expect(Maybe.from(value).value).toBe(value)
  })

  it('unbox(fn) folds the held value, either case', () => {
    const describeIt = (n: number | undefined) =>
      n === undefined ? 'none' : `got ${String(n)}`
    expect(Maybe.from<number>(5).unbox(describeIt)).toBe('got 5')
    expect(absent().unbox(describeIt)).toBe('none')
  })

  it('unbox(fn) runs fn once, on the very value held, a null included', () => {
    const fold = vi.fn((_: unknown) => 'folded')
    expect(Maybe.from(null).unbox(fold)).toBe('folded')
    expect(fold.mock.calls).toEqual([[null]])
  })

  it('unbox(fn) hands back exactly what fn returns', () => {
    const box = Maybe.from(5)
    const promise = Promise.resolve(5)
    expect(box.unbox(() => undefined)).toBeUndefined()
    expect(box.unbox(() => null)).toBeNull()
    expect(box.unbox(() => promise)).toBe(promise)
  })

  it('unbox(undefined) is an argument: it folds and throws, never unboxes', () => {
    const box = Maybe.from(5)
    // @ts-expect-error — undefined is not a folding callback (ADR 0003)
    expect(() => box.unbox(undefined)).toThrow(TypeError)
  })
})

describe('a whole chain', () => {
  it('reads top to bottom, from factory to terminal', () => {
    const log: string[] = []
    const label = (name: string | undefined) =>
      Maybe.from(name)
        .map((n) => n.trim())
        .ifJust((n) => log.push(n))
        .ifNothing(() => log.push('(none)'))
        .orElse('anon')
        .unbox((n) => `<${n}>`)
    expect(label(' Ada ')).toBe('<Ada>')
    expect(label(undefined)).toBe('<anon>')
    expect(log).toEqual(['Ada', '(none)'])
  })

  it('lets the very object a callback throws escape', () => {
    const error = new RangeError('boom')
    const boom = () => {
      throw error
    }
    expect(thrownBy(() => Maybe.just(1).map(boom))).toBe(error)
    expect(thrownBy(() => Maybe.just(1).andThen(boom))).toBe(error)
    expect(thrownBy(() => absent().fallback(boom))).toBe(error)
    expect(thrownBy(() => Maybe.just(1).act(boom))).toBe(error)
    expect(thrownBy(() => Maybe.just(1).ifJust(boom))).toBe(error)
    expect(thrownBy(() => absent().ifNothing(boom))).toBe(error)
    expect(thrownBy(() => Maybe.just(1).unbox(boom))).toBe(error)
  })
})
