import { describe, expect, it, vi } from 'vitest'
import { act, ifJust, ifNothing } from './act.js'
import { just, map, maybe, nothing } from './index.js'
import { pipe } from '../fn/index.js'

/* Values a truthiness or `== null` check would take for a Nothing. */
const falsyJusts = [0, '', false, null, NaN]

describe('act', () => {
  it('runs fn on a Just and hands the same value back, discarding the return', () => {
    const user = { name: 'Ada' }
    const fn = vi.fn(() => 'discarded')
    expect(act(fn, maybe(user))).toBe(user)
    expect(fn.mock.calls).toEqual([[user]])
  })

  it('runs fn on an explicit Nothing rather than returning the Mapper', () => {
    const fn = vi.fn(() => 'discarded')
    expect(act(fn, nothing<number>())).toBeUndefined()
    expect(fn.mock.calls).toEqual([[undefined]])
  })

  it('omitting the value defers: fn runs once per application, not before', () => {
    const fn = vi.fn((_: unknown) => 'discarded')
    const acting = act(fn)
    expect(fn).not.toHaveBeenCalled()
    expect(acting(maybe(1))).toBe(1)
    expect(acting(maybe<string>(undefined))).toBeUndefined()
    expect(fn.mock.calls).toEqual([[1], [undefined]])
  })
})

describe('ifJust', () => {
  it('runs fn on a Just and hands the same value back, discarding the return', () => {
    const user = { name: 'Ada' }
    const fn = vi.fn((_: { name: string }) => 'discarded')
    expect(ifJust(fn, maybe(user))).toBe(user)
    expect(fn.mock.calls).toEqual([[user]])
  })

  it.each(falsyJusts)('counts %s as a Just', (value) => {
    const fn = vi.fn((_: unknown) => 'discarded')
    expect(ifJust(fn, just(value))).toBe(value)
    expect(fn.mock.calls).toEqual([[value]])
  })

  it('passes an explicit Nothing through without running fn', () => {
    const fn = vi.fn((_: number) => 'discarded')
    expect(ifJust(fn, nothing<number>())).toBeUndefined()
    expect(fn).not.toHaveBeenCalled()
  })

  it('omitting the value defers', () => {
    const fn = vi.fn((_: number) => 'discarded')
    const acting = ifJust(fn)
    expect(acting(maybe(1))).toBe(1)
    expect(acting(maybe<number>(undefined))).toBeUndefined()
    expect(fn.mock.calls).toEqual([[1]])
  })
})

describe('ifNothing', () => {
  it('runs fn on an explicit Nothing with no argument, discarding the return', () => {
    const fn = vi.fn(() => 'discarded')
    expect(ifNothing(fn, nothing<number>())).toBeUndefined()
    expect(fn.mock.calls).toEqual([[]])
  })

  it.each(falsyJusts)(
    'passes the Just %s through without running fn',
    (value) => {
      const fn = vi.fn(() => 'discarded')
      expect(ifNothing(fn, just(value))).toBe(value)
      expect(fn).not.toHaveBeenCalled()
    },
  )

  it('omitting the value defers', () => {
    const fn = vi.fn(() => 'discarded')
    const acting = ifNothing(fn)
    expect(acting(maybe(1))).toBe(1)
    expect(fn).not.toHaveBeenCalled()
    expect(acting(maybe<number>(undefined))).toBeUndefined()
    expect(fn).toHaveBeenCalledTimes(1)
  })
})

describe('the family', () => {
  it('chains through pipe, each step passing the value on', () => {
    const seen: unknown[] = []
    const run = (value: number | undefined) =>
      pipe(
        value,
        act((v) => seen.push(['act', v])),
        ifJust((v: number) => seen.push(['ifJust', v])),
        ifNothing(() => seen.push(['ifNothing'])),
        map((n) => n * 2),
      )
    expect(run(21)).toBe(42)
    expect(run(undefined)).toBeUndefined()
    expect(seen).toEqual([
      ['act', 21],
      ['ifJust', 21],
      ['act', undefined],
      ['ifNothing'],
    ])
  })

  it('lets an error thrown by fn escape', () => {
    const boom = () => {
      throw new RangeError('boom')
    }
    expect(() => act(boom, maybe(1))).toThrow(RangeError)
    expect(() => ifJust(boom, maybe(1))).toThrow(RangeError)
    expect(() => ifNothing(boom, nothing<number>())).toThrow(RangeError)
  })
})
