import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { Fn } from './box.js'
import * as free from './index.js'
import { catchOnly, failure, ThrownError } from '../result/index.js'
import type { Result } from '../result/index.js'

/* Values a truthiness or nullish check would treat apart. */
const edgeValues = [undefined, null, 0, '', false, NaN]
const values = [...edgeValues, 5, 'x', { name: 'Ada' }]

/* What `run` throws, for checks on the thrown object itself. */
function thrownBy(run: () => unknown): unknown {
  try {
    run()
  } catch (thrown) {
    return thrown
  }
  throw new Error('expected run to throw')
}

function throwing(thrown: unknown): () => never {
  return () => {
    throw thrown
  }
}

describe('ways in', () => {
  it('from holds the very function it was given, without running it', () => {
    const fn = vi.fn((a: number, b: number) => a + b)
    expect(Fn.from(fn).unbox()).toBe(fn)
    expect(fn).not.toHaveBeenCalled()
  })

  it.each(values)('identity returns %s as it was', (value) => {
    expect(Fn.identity<unknown>().apply(value)).toBe(value)
  })

  it.each(values)('constant returns %s whatever it is called with', (value) => {
    const box = Fn.constant<unknown>(value)
    expect(box.apply()).toBe(value)
    expect(box.apply(1, 'ignored')).toBe(value)
  })

  it('constant holds a function as the value, never calling it', () => {
    const fn = vi.fn()
    expect(Fn.constant(fn).apply()).toBe(fn)
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('apply', () => {
  it('passes the arguments on exactly as given, once per call', () => {
    const fn = vi.fn((..._args: unknown[]) => 'ran')
    const box = Fn.from(fn)
    expect(box.apply()).toBe('ran')
    expect(box.apply(undefined)).toBe('ran')
    expect(box.apply(null, 0, '')).toBe('ran')
    expect(fn.mock.calls).toEqual([[], [undefined], [null, 0, '']])
    expect(fn.mock.calls.map((args) => args.length)).toEqual([0, 1, 3])
  })

  it.each(values)('hands back the returned %s', (value) => {
    expect(Fn.from(() => value).apply()).toBe(value)
  })

  it('hands back a returned promise by reference', () => {
    const promise = Promise.resolve(5)
    expect(Fn.from(() => promise).apply()).toBe(promise)
  })
})

describe('pipe', () => {
  it('runs the held function, then each step on the previous return', () => {
    const add = vi.fn((a: number, b: number) => a + b)
    const double = vi.fn((n: number) => n * 2)
    const label = vi.fn((n: number) => `n=${String(n)}`)
    expect(Fn.from(add).pipe(double, label).apply(1, 2)).toBe('n=6')
    expect(add.mock.calls).toEqual([[1, 2]])
    expect(double.mock.calls).toEqual([[3]])
    expect(label.mock.calls).toEqual([[6]])
  })

  it('runs nothing until applied, and everything again on each apply', () => {
    const held = vi.fn((n: number) => n + 1)
    const step = vi.fn((n: number) => n * 2)
    const box = Fn.from(held).pipe(step)
    expect(held).not.toHaveBeenCalled()
    expect(step).not.toHaveBeenCalled()
    expect([box.apply(1), box.apply(2)]).toEqual([4, 6])
    expect(held.mock.calls).toEqual([[1], [2]])
    expect(step.mock.calls).toEqual([[2], [3]])
  })

  it('passes the arguments to the held function exactly as given', () => {
    const held = vi.fn((..._args: unknown[]) => 0)
    const box = Fn.from(held).pipe(String)
    box.apply()
    box.apply(undefined)
    box.apply('', null)
    expect(held.mock.calls.map((args) => args.length)).toEqual([0, 1, 2])
    expect(held.mock.calls).toEqual([[], [undefined], ['', null]])
  })

  it.each(edgeValues)('gives a step %s like any other value', (value) => {
    const step = vi.fn((_: unknown) => value)
    const last = vi.fn((_: unknown) => 'ran')
    expect(
      Fn.from(() => value)
        .pipe(step, last)
        .apply(),
    ).toBe('ran')
    expect(step.mock.calls).toEqual([[value]])
    expect(last.mock.calls).toEqual([[value]])
  })

  it.each(values)('hands back the %s its last step returns', (value) => {
    const box = Fn.from(() => 'held').pipe((_: string) => value)
    expect(box.apply()).toBe(value)
  })

  it('gives a step a returned promise by reference, and hands one back', () => {
    const promise = Promise.resolve(5)
    const seen = vi.fn((p: Promise<number>) => p)
    expect(
      Fn.from(() => promise)
        .pipe(seen)
        .apply(),
    ).toBe(promise)
    expect(seen.mock.calls[0]?.[0]).toBe(promise)
  })

  it('takes all ten steps, in order', () => {
    const s = (mark: string) => (text: string) => text + mark
    const box = Fn.from(s('0')).pipe(
      s('1'),
      s('2'),
      s('3'),
      s('4'),
      s('5'),
      s('6'),
      s('7'),
      s('8'),
      s('9'),
      s('a'),
    )
    expect(box.apply('')).toBe('0123456789a')
  })

  it('leaves the Box it was called on as it was', () => {
    const held = (n: number) => n + 1
    const box = Fn.from(held)
    expect(box.pipe((n) => n * 2).apply(1)).toBe(4)
    expect(box.unbox()).toBe(held)
  })
})

describe('compose', () => {
  const mark = (m: string) => (text: string) => text + m

  it('runs the last step given first, and the held function last', () => {
    expect(Fn.from(mark('c')).compose(mark('b'), mark('a')).apply('')).toBe(
      'abc',
    )
    expect(free.compose(mark('c'), mark('b'), mark('a'))('')).toBe('abc')
  })

  it('a second compose prepends to the first', () => {
    const box = Fn.from(mark('c')).compose(mark('b')).compose(mark('a'))
    expect(box.apply('')).toBe('abc')
  })

  it('mixes with pipe, which appends', () => {
    const box = Fn.from(mark('b')).compose(mark('a')).pipe(mark('c'))
    expect(box.apply('')).toBe('abc')
  })

  it('gives each step one argument, once per apply, and runs nothing before', () => {
    const held = vi.fn((n: number) => n + 1)
    const step = vi.fn((s: string) => s.length)
    const box = Fn.from(held).compose(step)
    expect(held).not.toHaveBeenCalled()
    expect(step).not.toHaveBeenCalled()
    expect(box.apply('abc')).toBe(4)
    expect(step.mock.calls).toEqual([['abc']])
    expect(held.mock.calls).toEqual([[3]])
  })

  it('runs everything again on each apply', () => {
    const held = vi.fn((n: number) => n + 1)
    const step = vi.fn((s: string) => s.length)
    const box = Fn.from(held).compose(step)
    expect([box.apply('abc'), box.apply('')]).toEqual([4, 1])
    expect(step.mock.calls).toEqual([['abc'], ['']])
    expect(held.mock.calls).toEqual([[3], [0]])
  })

  it.each(edgeValues)('gives the held function %s like any other', (value) => {
    const held = vi.fn((_: unknown) => value)
    const step = vi.fn((_: unknown) => value)
    expect(Fn.from(held).compose(step).apply(value)).toBe(value)
    expect(step.mock.calls).toEqual([[value]])
    expect(held.mock.calls).toEqual([[value]])
  })

  it('gives a subject with optional parameters the one argument', () => {
    const held = vi.fn((...args: [n?: number, radix?: number]) => args.length)
    const box = Fn.from(held).compose((s: string) => s.length)
    expect(box.apply('abc')).toBe(1)
    expect(held.mock.calls).toEqual([[3]])
  })

  it('takes all ten steps, right to left', () => {
    const box = Fn.from(mark('a')).compose(
      mark('9'),
      mark('8'),
      mark('7'),
      mark('6'),
      mark('5'),
      mark('4'),
      mark('3'),
      mark('2'),
      mark('1'),
      mark('0'),
    )
    expect(box.apply('')).toBe('0123456789a')
  })

  it('leaves the Box it was called on as it was', () => {
    const held = mark('b')
    const box = Fn.from(held)
    expect(box.compose(mark('a')).apply('')).toBe('ab')
    expect(box.unbox()).toBe(held)
  })
})

describe('tryCatch', () => {
  it.each(values)('hands back a returned %s as the Success', (value) => {
    expect(
      Fn.from(() => value)
        .tryCatch()
        .apply(),
    ).toBe(value)
  })

  it('passes the arguments to the held function exactly as given', () => {
    const held = vi.fn((..._args: unknown[]) => 0)
    const box = Fn.from(held).tryCatch()
    expect(held).not.toHaveBeenCalled()
    box.apply()
    box.apply(undefined)
    box.apply('', null)
    expect(held.mock.calls).toEqual([[], [undefined], ['', null]])
    expect(held.mock.calls.map((args) => args.length)).toEqual([0, 1, 2])
  })

  it('without a handler, keeps the very Error thrown', () => {
    const error = new RangeError('')
    expect(Fn.from(throwing(error)).tryCatch().apply()).toBe(error)
  })

  it('without a handler, wraps anything else in a ThrownError', () => {
    const foreign: unknown = runInNewContext("new TypeError('bad')")
    const thrown = [...edgeValues, 'x', { name: 'Error', message: '' }, foreign]
    for (const value of thrown) {
      const result: unknown = Fn.from(throwing(value)).tryCatch().apply()
      expect(result).toBeInstanceOf(ThrownError)
      expect((result as ThrownError).thrown).toBe(value)
    }
  })

  it('gives the handler the thrown value itself, once and alone', () => {
    const thrown = { code: 'bad' }
    const handled = new RangeError('handled')
    const handler = vi.fn((_: unknown) => failure(handled))
    expect(Fn.from(throwing(thrown)).tryCatch(handler).apply()).toBe(handled)
    expect(handler.mock.calls).toEqual([[thrown]])
    expect(handler.mock.calls[0]?.[0]).toBe(thrown)
  })

  it.each(edgeValues)('gives the handler a thrown %s', (value) => {
    const handler = vi.fn((_: unknown) => new RangeError('handled'))
    Fn.from(throwing(value)).tryCatch(handler).apply()
    expect(handler.mock.calls).toEqual([[value]])
  })

  it('lets the handler recover, and leaves it alone when nothing throws', () => {
    const parse = (s: string): number => {
      if (s === '') {
        throw new RangeError('empty')
      }
      return s.length
    }
    const handler = vi.fn((_: unknown) => 0)
    const box = Fn.from(parse).tryCatch(handler)
    expect(box.apply('abc')).toBe(3)
    expect(handler).not.toHaveBeenCalled()
    expect(box.apply('')).toBe(0)
  })

  it('takes catchOnly, which lets the rest escape by identity', () => {
    const lift = (thrown: unknown) =>
      Fn.from(throwing(thrown)).tryCatch(catchOnly(RangeError))
    const kept = new RangeError('kept')
    const bug = new TypeError('bug')
    expect(lift(kept).apply()).toBe(kept)
    expect(thrownBy(() => lift(bug).apply())).toBe(bug)
  })

  it('refuses an explicit undefined or null handler at once, as result/tryCatch does', () => {
    const held = vi.fn(() => 0)
    const box = Fn.from(held)
    // @ts-expect-error — only an absent handler selects the default
    expect(() => box.tryCatch(undefined)).toThrow(TypeError)
    // @ts-expect-error — only an absent handler selects the default
    expect(() => box.tryCatch(null)).toThrow(TypeError)
    expect(held).not.toHaveBeenCalled()
  })

  it('hands back an Error the held function returns, past the handler', () => {
    const error = new RangeError('returned')
    const handler = vi.fn((_: unknown) => new TypeError('handled'))
    const box = Fn.from((): Error => error)
    expect(box.tryCatch(handler).apply()).toBe(error)
    expect(handler).not.toHaveBeenCalled()
  })

  it('leaves the Box it was called on as it was', () => {
    const error = new RangeError('boom')
    const held = throwing(error)
    const box = Fn.from(held)
    expect(box.tryCatch().apply()).toBe(error)
    expect(box.unbox()).toBe(held)
    expect(thrownBy(() => box.apply())).toBe(error)
  })

  it('covers what came before it in the chain, not what comes after', () => {
    const error = new RangeError('boom')
    const boom = throwing(error)
    const one = Fn.from(() => 1)
    expect(one.pipe(boom).tryCatch().apply()).toBe(error)
    expect(thrownBy(() => one.tryCatch().pipe(boom).apply())).toBe(error)
  })
})

describe('terminals', () => {
  const held = (n: number) => n + 1

  it('unbox() and .fn hand back the held function', () => {
    expect(Fn.from(held).unbox()).toBe(held)
    expect(Fn.from(held).fn).toBe(held)
  })

  it('unbox(fn) folds the held function itself, without running it', () => {
    const subject = vi.fn(held)
    const fold = vi.fn((f: (n: number) => number) => f)
    expect(Fn.from(subject).unbox(fold)).toBe(subject)
    expect(fold.mock.calls).toEqual([[subject]])
    expect(subject).not.toHaveBeenCalled()
  })

  it.each(values)('unbox(fn) hands back the %s that fn returns', (value) => {
    expect(Fn.from(held).unbox(() => value)).toBe(value)
  })

  it('unbox(fn) hands back a promise by reference', () => {
    const promise = Promise.resolve(5)
    expect(Fn.from(held).unbox(() => promise)).toBe(promise)
  })

  it('unbox(undefined) is an argument: it folds and throws, never unboxes', () => {
    const box = Fn.from(held)
    // @ts-expect-error — undefined is not a folding callback (ADR 0003)
    expect(() => box.unbox(undefined)).toThrow(TypeError)
  })
})

describe('what the callbacks see and throw', () => {
  it('no member hands its Box to a callback as `this`', () => {
    const seen: unknown[] = []
    function look(this: unknown): string {
      seen.push(this)
      return 'x'
    }
    const held: (s: string) => string = look
    const box = Fn.from(held)
    box.apply('')
    box.pipe(look).apply('')
    box.compose(look).apply('')
    box.tryCatch().apply('')
    box.unbox(look)
    Fn.from((): string => {
      throw new Error('boom')
    })
      .tryCatch(look as () => Result<string, Error>)
      .apply()
    expect(seen).toEqual(Array<undefined>(8).fill(undefined))
  })

  it.each([new RangeError('boom'), { code: 'plain' }])(
    'lets the very %s a callback throws escape',
    (thrown) => {
      const boom = throwing(thrown)
      const box = Fn.from((s: string) => s)
      expect(thrownBy(() => Fn.from(boom).apply())).toBe(thrown)
      expect(thrownBy(() => box.pipe(boom).apply(''))).toBe(thrown)
      expect(thrownBy(() => box.compose(boom).apply(''))).toBe(thrown)
      expect(thrownBy(() => box.unbox(boom))).toBe(thrown)
      const badHandler = Fn.from(throwing('first')).tryCatch(boom)
      expect(thrownBy(() => badHandler.apply())).toBe(thrown)
    },
  )
})
