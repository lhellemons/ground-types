import { describe, expect, it, vi } from 'vitest'
import { isAbortError } from '../abort/index.js'
import { AbortablePromise, fail, recoverWith } from '../promise/index.js'
import { resultify as promiseResultify } from '../promise/index.js'
import { failure, isFailure, success } from '../result/index.js'
import type { Result } from '../result/index.js'
import { RejectionError } from '../promise/index.js'
import { abortable } from './abortable.js'
import { resultify } from './resultify.js'
import type { AbortableCall, AsyncCall, Call } from './types.js'

describe('resultify', () => {
  it('passes its one input on as given, an absent one included', async () => {
    const seen: unknown[][] = []
    const lifted = resultify(fail, (...args: [input?: string | null]) => {
      seen.push(args)
    }) as (...args: unknown[]) => Promise<unknown>
    await lifted()
    await lifted(undefined)
    await lifted(null)
    await lifted('a')
    await lifted('a', 1, ['a'])
    expect(seen).toEqual([[], [undefined], [null], ['a'], ['a']])
    expect(seen.map((args) => args.length)).toEqual([0, 1, 1, 1, 1])
  })

  it('resolves with a Result, whether the Call resolves or rejects', async () => {
    const resolvingCallWithInput = (input: string) => Promise.resolve(input)
    const rejectingCallWithInput = (input: string) => Promise.reject(input)

    await expect(
      resultify(fail, resolvingCallWithInput)('input'),
    ).resolves.toEqual(success('input'))
    await expect(
      resultify(fail, rejectingCallWithInput)('input'),
    ).resolves.toEqual(failure(new RejectionError('input')))
    await expect(
      resultify(recoverWith('recovered'), rejectingCallWithInput)('input'),
    ).resolves.toEqual(success('recovered'))

    const resolvingCallWithoutInput = () =>
      AbortablePromise.of(Promise.resolve('success'))
    const rejectingCallWithoutInput = () =>
      AbortablePromise.of(Promise.reject('failure'))

    await expect(resultify(fail, resolvingCallWithoutInput)()).resolves.toEqual(
      success('success'),
    )
    await expect(resultify(fail, rejectingCallWithoutInput)()).resolves.toEqual(
      failure(new RejectionError('failure')),
    )
    await expect(
      resultify(recoverWith('recovered'), rejectingCallWithoutInput)(),
    ).resolves.toEqual(success('recovered'))
  })

  it('routes a synchronous throw to mapRejection, exactly as a rejection', async () => {
    // A Call may settle synchronously, so it may fail synchronously. Before
    // this the throw escaped the lift entirely, and only Calls that happened
    // to fail asynchronously reached mapRejection.
    const throwingCall = (input: string): string => {
      throw new Error(`refused ${input}`)
    }

    await expect(resultify(fail, throwingCall)('input')).resolves.toEqual(
      failure(new Error('refused input')),
    )
    await expect(
      resultify(recoverWith('recovered'), throwingCall)('input'),
    ).resolves.toEqual(success('recovered'))
  })

  it('passes a value through as it is, an Error included', async () => {
    const error = new RangeError('returned')
    const mapRejection = vi.fn(fail)
    for (const call of [() => error, () => Promise.resolve(error)]) {
      const lifted = await resultify(mapRejection, call)()
      expect(lifted).toBe(error)
      expect(isFailure(lifted)).toBe(true)
    }
    expect(mapRejection).not.toHaveBeenCalled()
  })

  describe.each([
    {
      path: 'throws',
      failing: (reason: Error): Call<string> => {
        return () => {
          throw reason
        }
      },
    },
    {
      path: 'rejects',
      failing: (reason: Error): Call<string> => {
        return () => Promise.reject(reason)
      },
    },
  ])('for a Call that $path', ({ failing }) => {
    it('rejects with what mapRejection throws, having called it once with the reason', async () => {
      const reason = new Error('down')
      const thrown = { code: 'plain' }
      const mapRejection = vi.fn((_: unknown) => {
        throw thrown
      })
      await expect(resultify(mapRejection, failing(reason))()).rejects.toBe(
        thrown,
      )
      expect(mapRejection.mock.calls).toEqual([[reason]])
      expect(mapRejection.mock.calls[0]?.[0]).toBe(reason)
    })

    it('rejects when mapRejection returns a thenable that rejects', async () => {
      class DeferredError extends Error {
        then(_: unknown, reject: (reason: unknown) => void) {
          reject('late')
        }
      }
      const mapRejection = vi.fn(() => failure(new DeferredError()))
      const lifted = resultify(mapRejection, failing(new Error('down')))
      await expect(lifted()).rejects.toBe('late')
      expect(mapRejection).toHaveBeenCalledTimes(1)
    })
  })

  it('works in curried mode', async () => {
    // <O, E, I> — the same order as promise/resultify<O, E>, plus the input.
    const liftCall = resultify<string, Error, string>(fail)
    const lifted = liftCall((input: string) => Promise.reject(input))

    await expect(lifted('input')).resolves.toEqual(
      failure(new RejectionError('input')),
    )
  })

  it('types the lifted Call as always returning a Promise', async () => {
    // The lift builds a promise whatever it was handed, so `Call`'s
    // `O | Promise<O>` declared a union whose left branch cannot occur and
    // left every caller to collapse it. A synchronous Call is the case that
    // proves it: even that one comes back as a promise.
    const lifted: AsyncCall<Result<string>, string> = resultify(
      fail,
      (input: string) => input,
    )
    const outcome: Promise<Result<string>> = lifted('input')

    expect(outcome).toBeInstanceOf(Promise)
    await expect(outcome).resolves.toEqual(success('input'))
  })

  it('produces a Call whose promise is not abortable', () => {
    const lifted = resultify(fail, () => new AbortablePromise<string>(() => {}))
    const promise = lifted()

    // Lifting hides the AbortablePromise it created, and resultify strips
    // abortability so that abort keeps one meaning. A Call that must stay
    // cancellable is lifted at the point of use instead — see below.
    expect(promise).not.toBeInstanceOf(AbortablePromise)
    expect((promise as { abort?: unknown }).abort).toBeUndefined()
  })

  it('stays cancellable when lifted at the point of use', async () => {
    // The pattern that keeps both properties: hold the AbortablePromise the
    // Call returns, and lift where the Result is consumed.
    const call: AbortableCall<string, string> = abortable(
      (_: string) => new AbortablePromise<string>(() => {}),
    )

    const inFlight = call('some input')
    const outcome: Promise<Result<string>> = promiseResultify(fail, inFlight)

    inFlight.abort()

    await expect(outcome).resolves.toSatisfy(isFailure)
    await expect(outcome).resolves.toSatisfy(isAbortError)
  })
})
