import { describe, expect, it } from 'vitest'
import { isAbortError } from '../abort/index.js'
import { AbortablePromise } from '../promise/index.js'
import { abortable } from './abortable.js'
import type { Call } from './types.js'

describe('abortable', () => {
  it('passes its one input on as given, an absent one included', async () => {
    const seen: unknown[][] = []
    const lifted = abortable((...args: [input?: string | null]) => {
      seen.push(args)
    }) as (...args: unknown[]) => Promise<void>
    await lifted()
    await lifted(undefined)
    await lifted(null)
    await lifted('a')
    await lifted('a', 1, ['a'])
    expect(seen).toEqual([[], [undefined], [null], ['a'], ['a']])
    expect(seen.map((args) => args.length)).toEqual([0, 1, 1, 1, 1])
  })
  it('turns a Call that returns a non-promise into an AbortableCall that resolves with that same value', async () => {
    const call = () => 'value'
    await expect(abortable(call)()).resolves.toEqual('value')
  })
  it('turns a Call that returns a regular Promise into an AbortableCall that wraps that Promise', async () => {
    const call = () => Promise.resolve('resolved value')
    await expect(abortable(call)()).resolves.toEqual('resolved value')

    const rejectingCall = () => Promise.reject('reason')
    await expect(abortable(rejectingCall)()).rejects.toEqual('reason')
  })
  it('preserves a Call that already returns an AbortablePromise', async () => {
    const call = () => AbortablePromise.resolve('resolved AbortablePromise')
    await expect(abortable(call)()).resolves.toEqual(
      'resolved AbortablePromise',
    )

    const rejectingCall = () =>
      AbortablePromise.reject('rejected AbortablePromise')
    await expect(abortable(rejectingCall)()).rejects.toEqual(
      'rejected AbortablePromise',
    )

    const abortingCall = () => AbortablePromise.abort()
    await expect(abortable(abortingCall)()).rejects.toSatisfy(isAbortError)
  })
  it('wraps a Call that returns a Proxy over an AbortablePromise, so abort no longer reaches the target through it', async () => {
    // A Proxy has no private field of the class, so it is no AbortablePromise,
    // even one that binds every method to the target.
    let aborted = false
    const target = new AbortablePromise<string>((_resolve, _reject, ctx) => {
      ctx.signal.addEventListener('abort', () => {
        aborted = true
      })
    })
    const binding = new Proxy(target, {
      get(t, key) {
        const value: unknown = Reflect.get(t, key)
        return typeof value === 'function'
          ? (value as (...args: unknown[]) => unknown).bind(t)
          : value
      },
    })

    const promise = abortable(() => binding)()
    promise.abort()

    expect(promise).not.toBe(binding)
    await expect(promise).rejects.toSatisfy(isAbortError)
    expect(aborted).toBe(false)
    target.abort()
    await expect(target).rejects.toSatisfy(isAbortError)
  })
  it('wraps a Call that returns a Proxy whose getPrototypeOf trap throws, as Promise.resolve does', async () => {
    const hostile = new Proxy(
      {},
      {
        getPrototypeOf(): never {
          throw new RangeError('trap')
        },
      },
    )

    await expect(abortable(() => hostile)()).resolves.toBe(hostile)
    await expect(Promise.resolve(hostile)).resolves.toBe(hostile)
  })
  it('reports a Call that throws synchronously as a rejection', async () => {
    // A Call may settle synchronously, so it may fail that way too. The lifted
    // Call is typed as returning an AbortablePromise, and it has to be one:
    // an AbortableCall that throws at the call site is a type that lies.
    const throwingCall: Call<string> = () => {
      throw new Error('refused')
    }

    const promise = abortable(throwingCall)()

    expect(promise).toBeInstanceOf(AbortablePromise)
    await expect(promise).rejects.toThrow('refused')
  })
})
