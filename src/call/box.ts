/* The class is declared privately and exported as a value binding only, so
   the instance type has no spellable name: `Call` in type position resolves
   to the unboxed alias below. Only `export const` plus a locally declared
   type alias produces that split — the tidier-looking matched export
   clauses fail, and fail in the direction that hands the *class* the type
   meaning. See docs/adr/0005-box-classes.md. */

import { abortable, resultify } from './index.js'
import type { AbortableCall, AsyncCall } from './index.js'
import type { Mapper } from '../fn/index.js'
import type { AbortablePromise } from '../promise/index.js'
import type { Result } from '../result/index.js'

/**
 * The unboxed type, under the capitalised name: `Call` written in type
 * position is `./index.js`'s `Call`, never the Box. One name, both
 * meanings — the class below in value position, this alias in type
 * position.
 */
export type Call<O = void, I = void> = import('./index.js').Call<O, I>

/** Any Call at all — the constraint a boxed subject must satisfy. */
type AnyCall = (input: never) => unknown

/** The held Call's output, whichever way it settles. */
type OutputOf<R extends AnyCall> = Awaited<ReturnType<R>>

/** The held Call's input. */
type InputOf<R extends AnyCall> = Parameters<R>[0]

/**
 * Closes the order that would silently discard an abort handle, surfacing
 * the diagnostic as a readable string: `resultify` builds its own plain
 * promise, so lifting an already-abortable Call would leave its caller no
 * handle to abort — invoke the Call and lift its promise with
 * `promise/resultify` instead. It judges the declared return type as a
 * whole: a Call declared to return `string | AbortablePromise<string>`, or
 * a plain `Promise` where it returns an `AbortablePromise`, passes, and
 * the handle is lost. Exported so its exact wording can be pinned by
 * type-level tests, like `NotAResult`/`NotAPromise`.
 */
export type NotAbortable<R extends AnyCall> =
  ReturnType<R> extends AbortablePromise<unknown>
    ? 'This Call is already abortable — resultify would discard the abort handle; invoke it and lift its promise with promise/resultify instead'
    : unknown

/**
 * The Call Box: a transient chain builder over a `Call` (see CONTEXT.md's
 * Box entry). Enter through the static factory, lift with
 * {@link resultify} and {@link abortable} — in that order; the other is a
 * compile error for a Call whose declared return type is an
 * `AbortablePromise` (see {@link NotAbortable}) — and leave through a
 * terminal: `unbox()`, `.call`, or `invoke(input)`, which terminates by
 * running the held Call and hands back what it returns: an
 * `AbortablePromise` once lifted with {@link abortable}, a plain promise
 * once lifted with {@link resultify} alone. The Box layer stops here
 * (docs/adr/0005-box-classes.md). To adapt a Call's input, compose it as
 * an `Fn` and re-enter through {@link from}.
 */
class CallBox<R extends AnyCall> {
  readonly #held: R

  /* Instances come only from the static factory. */
  private constructor(held: R) {
    this.#held = held
  }

  /* The held Call, typed as the `Call` the `/call` functions take: the
     checker cannot relate an unresolved `R` to one. Read it into a local
     before calling it: called as a property, it would receive this Box as
     its `this`. */
  get #call(): Call<OutputOf<R>, InputOf<R>> {
    return this.#held as unknown as Call<OutputOf<R>, InputOf<R>>
  }

  /** Boxes a Call — synchronous-settling, asynchronous, or abortable. */
  static from<C extends AnyCall>(call: C): CallBox<C> {
    return new CallBox(call)
  }

  /**
   * Lifts the held Call into an `AbortableCall` — the counterpart of
   * `call/abortable`, so the caller of the lifted Call holds a handle it
   * can abort. Aborting acts only while the handle is pending; a settled
   * handle keeps its outcome. It reaches the work itself only when the
   * held Call returns an `AbortablePromise`. Otherwise, and so always
   * after {@link resultify}, it rejects the handle with an `AbortError`,
   * the work runs on, and its outcome is discarded — after
   * {@link resultify}, `mapRejection` still runs if the work then fails,
   * and what it returns is discarded.
   */
  abortable(): CallBox<AbortableCall<OutputOf<R>, InputOf<R>>> {
    return new CallBox(abortable(this.#call))
  }

  /**
   * Lifts the held Call into an `AsyncCall` of a `Result` — the
   * counterpart of `call/resultify`. A value the held Call returns or
   * resolves with passes through as it is: a `Success`, unless it is an
   * `Error`. Every failure, thrown or rejected, goes to `mapRejection`,
   * which decides what the lifted Call resolves with: `promise/fail` to
   * report a `Failure`, `promise/recoverWith` to substitute a default. The
   * lifted Call rejects when `mapRejection` throws or returns a thenable
   * that rejects. Not applicable to an already-abortable Call (see
   * {@link NotAbortable}) — lift to a `Result` first, then wrap for a
   * handle.
   */
  resultify<E extends Error = Error>(
    mapRejection: Mapper<unknown, Result<OutputOf<R>, E>> & NotAbortable<R>,
  ): CallBox<AsyncCall<Result<OutputOf<R>, E>, InputOf<R>>> {
    return new CallBox(resultify(mapRejection, this.#call))
  }

  /**
   * Terminal: runs the held Call with its input. A Call that takes nothing
   * is invoked as `invoke()` when typed as a `Call<O>`; one inferred from a
   * function with no parameters (`() => Widget`) has an input of type
   * `undefined`, and takes `invoke(undefined)`.
   */
  invoke(input: InputOf<R>): ReturnType<R> {
    const call = this.#call
    return call(input) as ReturnType<R>
  }

  /** Terminal: hands back the held Call. */
  unbox(): R
  /**
   * Terminal, folding: applies `fn` to the held Call and hands back its
   * result. `unbox(undefined)` is an argument, not a zero-arg call
   * (docs/adr/0003-currying.md), and a compile error.
   */
  unbox<U>(fn: (call: R) => U): U
  unbox<U>(...fn: [] | [(call: R) => U]): R | U {
    if (fn.length === 0) {
      return this.#held
    }
    const [fold] = fn
    return fold(this.#held)
  }

  /** Terminal: the held Call, as a property read. */
  get call(): R {
    return this.#held
  }
}

export const Call = CallBox
