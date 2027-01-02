import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { Call } from './box.js'
import { isAbortError } from '../abort/index.js'
import { Fn } from '../fn/box.js'
import {
  AbortablePromise,
  fail,
  recoverWith,
  RejectionError,
} from '../promise/index.js'
import { failure } from '../result/index.js'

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

/* What `promise` rejects with, for checks on the reason itself. */
async function reasonOf(promise: Promise<unknown>): Promise<unknown> {
  let value: unknown
  try {
    value = await promise
  } catch (reason) {
    return reason
  }
  throw new Error(`expected a rejection, got ${String(value)}`)
}

/* The two ways a Call can fail with `reason`. */
const failingCalls = (reason: unknown) => [
  (_: string): Promise<string> => Promise.reject(reason),
  (_: string): Promise<string> => {
    throw reason
  },
]

describe('from', () => {
  it('holds the very Call it was given, without running it', () => {
    const call = vi.fn((s: string) => s)
    const box = Call.from(call)
    expect(box.unbox()).toBe(call)
    expect(box.call).toBe(call)
    expect(call).not.toHaveBeenCalled()
  })
})

describe('invoke', () => {
  it.each(values)('runs the held Call once, on the input %s', (value) => {
    const call = vi.fn((_: unknown) => 'ran')
    expect(Call.from(call).invoke(value)).toBe('ran')
    expect(call.mock.calls).toEqual([[value]])
  })

  it.each(values)('hands back the returned %s', (value) => {
    expect(Call.from((_: string) => value).invoke('')).toBe(value)
  })

  it('keeps an absent input absent, lifted or not', async () => {
    const call = vi.fn((..._args: [input?: string]) => 'ran')
    const box = Call.from(call)
    box.invoke()
    box.invoke(undefined)
    await box.abortable().invoke()
    await box.resultify(fail).invoke()
    await box.resultify(fail).abortable().invoke()
    await box.abortable().invoke(undefined)
    expect(call.mock.calls.map((args) => args.length)).toEqual([
      0, 1, 0, 0, 0, 1,
    ])
  })

  it('runs a Call that takes nothing', async () => {
    const box = Call.from(() => 'ran')
    expect(box.invoke()).toBe('ran')
    expect(await box.abortable().invoke()).toBe('ran')
  })

  it('calls the held function without a receiver', () => {
    const box = Call.from(function (this: void) {
      return this
    })
    expect(box.invoke()).toBe(undefined)
  })

  it('hands back a returned promise by reference', () => {
    const plain = Promise.resolve(5)
    const abortable = AbortablePromise.resolve(5)
    expect(Call.from((_: string) => plain).invoke('')).toBe(plain)
    expect(Call.from((_: string) => abortable).invoke('')).toBe(abortable)
  })

  it.each([new RangeError('boom'), { code: 'plain' }])(
    'lets the very %s an unlifted Call throws escape at the call site',
    (thrown) => {
      const box = Call.from((_: string) => {
        throw thrown
      })
      expect(thrownBy(() => box.invoke(''))).toBe(thrown)
    },
  )
})

describe('abortable', () => {
  it.each(values)(
    'resolves with the %s the Call returns or resolves with',
    async (value) => {
      const sync = Call.from((_: string) => value).abortable()
      const async = Call.from((_: string) => Promise.resolve(value)).abortable()
      expect(sync.invoke('')).toBeInstanceOf(AbortablePromise)
      expect(await sync.invoke('')).toBe(value)
      expect(async.invoke('')).toBeInstanceOf(AbortablePromise)
      expect(await async.invoke('')).toBe(value)
    },
  )

  it('runs the Call once per invoke, on the input, and not before', async () => {
    const call = vi.fn((_: string | undefined) => 'ran')
    const box = Call.from(call).abortable()
    expect(call).not.toHaveBeenCalled()
    await box.invoke('a')
    await box.invoke(undefined)
    expect(call.mock.calls).toEqual([['a'], [undefined]])
  })

  it('hands back an AbortablePromise by reference, so abort reaches the work', async () => {
    const onAbort = vi.fn()
    const work = new AbortablePromise<string>((_resolve, _reject, ctx) => {
      ctx.signal.addEventListener('abort', onAbort)
    })
    const handle = Call.from((_: string) => work)
      .abortable()
      .invoke('')
    expect(handle).toBe(work)
    handle.abort()
    expect(isAbortError(await reasonOf(handle))).toBe(true)
    expect(onAbort).toHaveBeenCalledTimes(1)
  })

  it('over a plain promise, abort rejects the handle alone', async () => {
    let finish = (_: string): void => undefined
    const work = new Promise<string>((resolve) => {
      finish = resolve
    })
    const handle = Call.from((_: string) => work)
      .abortable()
      .invoke('')
    handle.abort()
    expect(isAbortError(await reasonOf(handle))).toBe(true)
    finish('done')
    expect(await work).toBe('done')
  })

  it.each([...edgeValues, new RangeError(''), { code: 'plain' }])(
    'rejects with the very %s the Call throws or rejects with',
    async (reason) => {
      for (const call of failingCalls(reason)) {
        const handle = Call.from(call).abortable().invoke('')
        expect(handle).toBeInstanceOf(AbortablePromise)
        expect(await reasonOf(handle)).toBe(reason)
      }
    },
  )
})

describe('resultify', () => {
  it.each(values)(
    'resolves with the %s the Call returns or resolves with',
    async (value) => {
      const mapRejection = vi.fn((_: unknown) => failure(new Error('unused')))
      const calls = [
        (_: string) => value,
        (_: string) => Promise.resolve(value),
      ]
      for (const call of calls) {
        const lifted = Call.from(call).resultify(mapRejection)
        expect(await lifted.invoke('')).toBe(value)
      }
      expect(mapRejection).not.toHaveBeenCalled()
    },
  )

  it('runs the Call once per invoke, on the input, and not before', async () => {
    const call = vi.fn((_: string | undefined) => 'ran')
    const box = Call.from(call).resultify(fail)
    expect(call).not.toHaveBeenCalled()
    await box.invoke('a')
    await box.invoke(undefined)
    expect(call.mock.calls).toEqual([['a'], [undefined]])
  })

  it.each([...edgeValues, new RangeError(''), { code: 'plain' }])(
    'gives mapRejection the very %s thrown or rejected with, once and alone',
    async (reason) => {
      const mapped = new RangeError('mapped')
      for (const call of failingCalls(reason)) {
        const mapRejection = vi.fn((_: unknown) => failure(mapped))
        const lifted = Call.from(call).resultify(mapRejection)
        expect(await lifted.invoke('')).toBe(mapped)
        expect(mapRejection.mock.calls).toEqual([[reason]])
        expect(mapRejection.mock.calls[0]?.[0]).toBe(reason)
      }
    },
  )

  it('with fail, keeps the very Error and wraps anything else', async () => {
    const error = new RangeError('')
    for (const call of failingCalls(error)) {
      expect(await Call.from(call).resultify(fail).invoke('')).toBe(error)
    }
    const foreign: unknown = runInNewContext("new TypeError('bad')")
    for (const reason of [null, '', { name: 'Error', message: '' }, foreign]) {
      for (const call of failingCalls(reason)) {
        const result: unknown = await Call.from(call).resultify(fail).invoke('')
        expect(result).toBeInstanceOf(RejectionError)
        expect((result as RejectionError).reason).toBe(reason)
      }
    }
  })

  it('with recoverWith, substitutes a default', async () => {
    for (const call of failingCalls('down')) {
      const box = Call.from(call).resultify(recoverWith('default'))
      expect(await box.invoke('')).toBe('default')
    }
  })

  it('rejects with what mapRejection throws', async () => {
    const thrown = { code: 'plain' }
    for (const call of failingCalls('down')) {
      const box = Call.from(call).resultify(() => {
        throw thrown
      })
      expect(await reasonOf(box.invoke(''))).toBe(thrown)
    }
  })

  it('returns a plain promise, with no handle to abort', async () => {
    const promise = Call.from((s: string) => s)
      .resultify(fail)
      .invoke('')
    expect(promise).toBeInstanceOf(Promise)
    expect(promise).not.toBeInstanceOf(AbortablePromise)
    await promise
  })
})

describe('the lifts together', () => {
  it('resultify then abortable: a Result, behind a handle', async () => {
    const error = new RangeError('down')
    for (const call of failingCalls(error)) {
      const handle = Call.from(call).resultify(fail).abortable().invoke('')
      expect(handle).toBeInstanceOf(AbortablePromise)
      expect(await handle).toBe(error)
    }
  })

  it('aborting that handle rejects it and leaves the work running', async () => {
    const onAbort = vi.fn()
    let finish = (_: string): void => undefined
    const work = new AbortablePromise<string>((resolve, _reject, ctx) => {
      ctx.signal.addEventListener('abort', onAbort)
      finish = resolve
    })
    // Typed as a plain promise: NotAbortable refuses an abortable Call.
    const handle = Call.from((_: string): Promise<string> => work)
      .resultify(fail)
      .abortable()
      .invoke('')
    handle.abort()
    expect(isAbortError(await reasonOf(handle))).toBe(true)
    expect(onAbort).not.toHaveBeenCalled()
    finish('done')
    expect(await work).toBe('done')
  })

  it('a failure after that abort still reaches mapRejection, its outcome discarded', async () => {
    let refuse = (_: unknown): void => undefined
    const work = new Promise<string>((_resolve, reject) => {
      refuse = reject
    })
    const mapRejection = vi.fn((_: unknown) => 'recovered')
    const handle = Call.from((_: string) => work)
      .resultify(mapRejection)
      .abortable()
      .invoke('')
    handle.abort()
    expect(isAbortError(await reasonOf(handle))).toBe(true)
    expect(mapRejection).not.toHaveBeenCalled()
    refuse('late')
    expect(await reasonOf(work)).toBe('late')
    await vi.waitFor(() => expect(mapRejection.mock.calls).toEqual([['late']]))
    expect(isAbortError(await reasonOf(handle))).toBe(true)
  })

  it('aborting a settled handle changes nothing', async () => {
    const handle = Call.from((s: string) => s)
      .resultify(fail)
      .abortable()
      .invoke('done')
    expect(await handle).toBe('done')
    handle.abort()
    expect(await handle).toBe('done')
  })

  it('a lift leaves the Box it was called on as it was', () => {
    const call = (s: string) => s
    const box = Call.from(call)
    expect(box.abortable().call).not.toBe(call)
    expect(box.resultify(fail).call).not.toBe(call)
    expect(box.call).toBe(call)
  })

  it('crosses through Fn to adapt the input', async () => {
    const lookup = vi.fn((id: number) => `user ${String(id)}`)
    const adapted = Fn.from(lookup).compose((s: string) => s.length).fn
    expect(await Call.from(adapted).resultify(fail).invoke('abc')).toBe(
      'user 3',
    )
    expect(lookup.mock.calls).toEqual([[3]])
  })
})

describe('unbox with a fold', () => {
  const box = Call.from((s: string) => s)

  it('folds the held Call itself, without running it', () => {
    const call = vi.fn((s: string) => s)
    const fold = vi.fn((c: (s: string) => string) => c)
    expect(Call.from(call).unbox(fold)).toBe(call)
    expect(fold.mock.calls).toEqual([[call]])
    expect(call).not.toHaveBeenCalled()
  })

  it.each(values)('hands back the %s that fn returns', (value) => {
    expect(box.unbox(() => value)).toBe(value)
  })

  it('hands back a promise by reference, and lets a throw escape', () => {
    const promise = Promise.resolve(5)
    const thrown = { code: 'plain' }
    expect(box.unbox(() => promise)).toBe(promise)
    expect(
      thrownBy(() =>
        box.unbox(() => {
          throw thrown
        }),
      ),
    ).toBe(thrown)
  })

  it('unbox(undefined) is an argument: it folds and throws, never unboxes', () => {
    // @ts-expect-error — undefined is not a folding callback (ADR 0003)
    expect(() => box.unbox(undefined)).toThrow(TypeError)
  })
})

it('no member hands its Box to a callback as `this`', async () => {
  const seen: unknown[] = []
  function look(this: unknown): string {
    seen.push(this)
    return 'x'
  }
  const held: (s: string) => string = look
  const box = Call.from(held)
  box.invoke('')
  await box.abortable().invoke('')
  await box.resultify(fail).invoke('')
  box.unbox(look)
  for (const call of failingCalls('down')) {
    await Call.from(call).resultify(look).invoke('')
  }
  expect(seen).toEqual(Array<undefined>(6).fill(undefined))
})
