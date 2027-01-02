/* The class is declared privately and exported as a value binding only, so
   the instance type has no spellable name: `Call` in type position resolves
   to the unboxed alias below. Only `export const` plus a locally declared
   type alias produces that split — the tidier-looking matched export
   clauses fail, and fail in the direction that hands the *class* the type
   meaning. See docs/adr/0005-box-classes.md. */

import { abortable, resultify } from './index.js'
import { invokeWith } from './invoke-with.js'
import type { Mapper } from '../fn/index.js'
import type { AbortablePromise } from '../promise/index.js'
import type { Result } from '../result/index.js'
import type { ErrorOf, IsAny } from '../result/internal.js'
import type { InputArgs } from '../internal/params-of.js'

/**
 * The unboxed type, under the capitalised name: `Call` written in type
 * position is `./index.js`'s `Call`, never the Box. One name, both
 * meanings — the class below in value position, this alias in type
 * position.
 */
export type Call<O = void, I = void> = import('./index.js').Call<O, I>

/** Any Call at all — the constraint a boxed subject must satisfy. */
type AnyCall = (...input: never[]) => unknown

/**
 * What `from` takes: an {@link AnyCall} that can be called without a
 * receiver. One that declares a `this` it needs is refused.
 */
type FreeStandingCall = (this: undefined, input: never) => unknown

/** The held Call's output, whichever way it settles. */
type OutputOf<R extends AnyCall> = Awaited<ReturnType<R>>

/**
 * A lifted Call: it takes what the held Call takes, so an input that may be
 * left out still may, and one the held Call refuses still is.
 */
type Lifted<R extends AnyCall, Out> = (...input: InvokeArgs<R>) => Out

/**
 * What `invoke` takes: nothing for a held function that takes nothing, an
 * input or nothing when its input is optional, and the input otherwise.
 * `[input: never]`, which no call fits, when the members of a union take
 * lists of different lengths.
 */
type InvokeArgs<R extends AnyCall> = [InputArgs<R>] extends [never]
  ? [input: never]
  : InputArgs<R>

/**
 * Closes the order that would silently discard an abort handle, surfacing
 * the diagnostic as a readable string: `resultify` builds its own plain
 * promise, so lifting an already-abortable Call would leave its caller no
 * handle to abort — invoke the Call and lift its promise with
 * `promise/resultify` instead. A Call that is abortable on some paths only,
 * declared to return `string | AbortablePromise<string>`, is refused too; one
 * that always throws passes. It judges the declared return type: a Call
 * declared to return a plain `Promise`, `unknown` or `any` where it returns
 * an `AbortablePromise` passes, and the handle is lost. Exported so its exact
 * wording can be pinned by type-level tests, like `NotAResult`/`NotAPromise`.
 */
export type NotAbortable<R extends AnyCall> =
  IsAny<ReturnType<R>> extends true
    ? unknown
    : [Extract<ReturnType<R>, AbortablePromise<unknown>>] extends [never]
      ? unknown
      : 'This Call is already abortable — resultify would discard the abort handle; invoke it and lift its promise with promise/resultify instead'

/* The free lifts, typed to hand back the parameter list a member restates:
   they pass on at most one argument, whatever the list. */
const liftAbortable = abortable as <O, Args extends unknown[]>(
  call: Call<O, never>,
) => (...input: Args) => AbortablePromise<O>
const liftResult = resultify as <O, E extends Error, Args extends unknown[]>(
  mapRejection: Mapper<unknown, Result<O, E>>,
  call: Call<O, never>,
) => (...input: Args) => Promise<Result<O, E | ErrorOf<O>>>

/**
 * The Call Box: a transient chain builder over a `Call` (see CONTEXT.md's
 * Box entry). Enter through the static factory, lift with
 * {@link resultify} and {@link abortable} — in that order; the other is a
 * compile error for a Call whose declared return type has an
 * `AbortablePromise` in it (see {@link NotAbortable}) — and leave through a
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
  get #call(): Call<OutputOf<R>, never> {
    return this.#held as unknown as Call<OutputOf<R>, never>
  }

  /**
   * Boxes a Call — synchronous-settling, asynchronous, or abortable. It is
   * called without a receiver, so one that declares the `this` it needs is
   * refused: pass `owner.load.bind(owner)` or `(id: Id) => owner.load(id)`.
   * Do the same for a method that uses `this` without declaring it, which the
   * types cannot tell apart and which compiles.
   *
   * A union of Calls is held as one: it takes an input every member accepts,
   * and cannot be invoked when one takes an input and another takes none. Of
   * an overloaded function the types see the last overload only: box an arrow
   * function that makes the one call you mean.
   */
  static from<C extends FreeStandingCall>(call: C): CallBox<C> {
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
  abortable(): CallBox<Lifted<R, AbortablePromise<OutputOf<R>>>> {
    return new CallBox(liftAbortable(this.#call))
  }

  /**
   * Lifts the held Call into an `AsyncCall` of a `Result` — the
   * counterpart of `call/resultify`. A value the held Call returns or
   * resolves with passes through as it is: a `Success`, unless it is an
   * `Error`, which joins the error type when the output type names it.
   * Every failure, thrown or rejected, goes to `mapRejection`,
   * which decides what the lifted Call resolves with: `promise/fail` to
   * report a `Failure`, `promise/recoverWith` to substitute a default. The
   * lifted Call rejects when `mapRejection` throws or returns a thenable
   * that rejects. Not applicable to an already-abortable Call (see
   * {@link NotAbortable}) — lift to a `Result` first, then wrap for a
   * handle.
   */
  resultify<E extends Error = Error>(
    mapRejection: Mapper<unknown, Result<OutputOf<R>, E>> & NotAbortable<R>,
  ): CallBox<
    Lifted<R, Promise<Result<OutputOf<R>, E | ErrorOf<OutputOf<R>>>>>
  > {
    return new CallBox(liftResult(mapRejection, this.#call))
  }

  /**
   * Terminal: runs the held Call with its input, and with none when it takes
   * nothing or its input is optional and left out. The held Call is then
   * called with no argument, not with `undefined`.
   */
  invoke(...input: InvokeArgs<R>): ReturnType<R> {
    return invokeWith(this.#call, input) as ReturnType<R>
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
