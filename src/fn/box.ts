/* The class is declared privately and exported as a value binding only, so
   the instance type has no spellable name: `Fn` in type position resolves
   to the unboxed alias below. Only `export const` plus a locally declared
   type alias produces that split — the tidier-looking matched export
   clauses fail, and fail in the direction that hands the *class* the type
   meaning. See docs/adr/0005-box-classes.md. */

import { compose, constant, identity, pipe } from './index.js'
import type { Mapper } from './index.js'
import { tryCatch } from '../result/index.js'
import type { NotAGenerator, NotAPromise, Result } from '../result/index.js'
import type { ErrorOf } from '../result/internal.js'
import type { OneInput, ParamsOf } from '../internal/params-of.js'

/**
 * The unboxed type, under the capitalised name: `Fn` written in type
 * position is `./index.js`'s `Fn`, never the Box. One name, both
 * meanings — the class below in value position, this alias in type
 * position.
 */
export type Fn<
  Return = unknown,
  Args extends unknown[] = unknown[],
> = import('./index.js').Fn<Return, Args>

/** Any function at all — the constraint a boxed subject must satisfy. */
type AnyFn = (...args: never[]) => unknown

/**
 * What `from` takes: an {@link AnyFn} that can be called without a receiver.
 * One that declares a `this` it needs is refused.
 */
type FreeStandingFn = (this: undefined, ...args: never) => unknown

/** The one input a composed step produces for the held function. */
type InputOf<R extends AnyFn> = OneInput<R>[0]

/**
 * Gates `compose` to a subject that can be called with exactly one argument,
 * surfacing the diagnostic as a readable string: a prepended step replaces
 * the whole parameter list, and what it returns is the only argument left. A
 * subject whose other parameters are optional passes; one that takes nothing
 * is refused, since the step's return would be discarded. Exported so its
 * exact wording can be pinned by type-level tests, like
 * `NotAResult`/`NotAPromise`.
 */
export type TakesOneArgument<R extends AnyFn> = [ParamsOf<R>] extends [never]
  ? 'compose prepends a step, whose return is the only argument the held function gets — the functions in this union share no parameter list; pick one before boxing it'
  : ParamsOf<R> extends []
    ? 'compose prepends a step, whose return is the only argument the held function gets — this function takes no argument, so it would be discarded'
    : [OneInput<R>] extends [never]
      ? 'compose prepends a step, whose return is the only argument the held function gets — this function requires more than one; use .pipe to transform its return instead'
      : unknown

/**
 * Rejects a `tryCatch` subject that can return a thenable, surfacing the
 * diagnostic as a readable string: `tryCatch` is the synchronous lift, and
 * its asynchronous twin is `Call`'s `resultify`. Exported so its exact
 * wording can be pinned by type-level tests, like
 * `NotAResult`/`NotAPromise`.
 */
export type NotAsync<R extends AnyFn> =
  NotAPromise<ReturnType<R>> extends string
    ? 'This function returns a Promise (or thenable) — tryCatch is the synchronous lift; use call/resultify or promise/resultify instead'
    : unknown

/* What `tryCatch` asks of its subject: {@link NotAsync}, then the free
   function's own `NotAGenerator`. One message at a time: two intersected
   would be `never`, and say nothing. */
type RunsNow<R extends AnyFn> =
  NotAsync<R> extends string ? NotAsync<R> : NotAGenerator<ReturnType<R>>

/* The free functions behind the members that restate their signatures,
   typed to take a forwarded argument list: the steps of a ladder, or
   `tryCatch`'s handler, whose absence (never an `undefined`) selects the
   default one. */
const pipeAll = pipe as (value: unknown, ...fns: AnyFn[]) => unknown
const composeAll = compose as (...fns: AnyFn[]) => Mapper<unknown, unknown>
const liftThrows = tryCatch as <T, Args extends unknown[], E extends Error>(
  fn: (...args: Args) => T,
  ...errorHandler: [] | [Mapper<unknown, Result<T, E>>]
) => (...args: Args) => Result<T, E>

/**
 * The Fn Box: a transient chain builder over a function of any arity (see
 * CONTEXT.md's Box entry). Enter through a static factory, chain, and
 * leave through a terminal — `unbox()`, `.fn`, or `apply(...)`, which
 * terminates by running the held function. {@link pipe} transforms the
 * return and keeps the parameter list; {@link compose} prepends in its own
 * right-to-left direction, one-argument subjects only — a chain may mix
 * directions (docs/adr/0005-box-classes.md).
 */
class FnBox<R extends AnyFn> {
  readonly #held: R

  /* Instances come only from the static factories. */
  private constructor(held: R) {
    this.#held = held
  }

  /* The held function, typed by the parameter list and return its members
     restate. Read it into a local before calling it: called as a property,
     it would receive this Box as its `this`. */
  get #callable(): (...args: ParamsOf<R>) => ReturnType<R> {
    return this.#held as unknown as (...args: ParamsOf<R>) => ReturnType<R>
  }

  /**
   * Boxes a function of any arity. It is called without a receiver, so one
   * that declares the `this` it needs is refused: pass `owner.read.bind(owner)`
   * or `(s: string) => owner.read(s)`. Do the same for a method that uses
   * `this` without declaring it, which the types cannot tell apart and which
   * compiles.
   *
   * A union of functions is held as one: it takes what every member accepts,
   * and cannot be applied when their parameter lists differ in length. Of an
   * overloaded function the types see the last overload only, so its
   * parameters and return type may not be those of the overload a call
   * selects: box an arrow function that makes the one call you mean,
   * `Fn.from((s: string) => parse(s))`.
   */
  static from<F extends FreeStandingFn>(fn: F): FnBox<F> {
    return new FnBox(fn)
  }

  /**
   * Boxes the identity {@link Mapper} for a `T` — the counterpart of
   * `fn/identity`, as a way in: the free function takes the value, this
   * static takes none and hands back the Box of the Mapper.
   */
  static identity<T>(): FnBox<Mapper<T, T>> {
    return new FnBox<Mapper<T, T>>(identity)
  }

  /**
   * Boxes a function that ignores its arguments and always returns `t` —
   * the counterpart of `fn/constant`.
   */
  static constant<T>(t: T): FnBox<(..._: unknown[]) => T> {
    return new FnBox(constant(t))
  }

  /**
   * Appends steps left to right — the counterpart of `fn/pipe`, with the
   * subject's eventual arguments in place of `pipe`'s value: transforms
   * the held function's return type and leaves its parameter list alone,
   * so an n-ary subject chains too. Typed up to ten steps, like `pipe`.
   */
  pipe<U>(f1: Mapper<ReturnType<R>, U>): FnBox<(...args: ParamsOf<R>) => U>
  pipe<B, U>(
    f1: Mapper<ReturnType<R>, B>,
    f2: Mapper<B, U>,
  ): FnBox<(...args: ParamsOf<R>) => U>
  pipe<B, C, U>(
    f1: Mapper<ReturnType<R>, B>,
    f2: Mapper<B, C>,
    f3: Mapper<C, U>,
  ): FnBox<(...args: ParamsOf<R>) => U>
  pipe<B, C, D, U>(
    f1: Mapper<ReturnType<R>, B>,
    f2: Mapper<B, C>,
    f3: Mapper<C, D>,
    f4: Mapper<D, U>,
  ): FnBox<(...args: ParamsOf<R>) => U>
  pipe<B, C, D, E, U>(
    f1: Mapper<ReturnType<R>, B>,
    f2: Mapper<B, C>,
    f3: Mapper<C, D>,
    f4: Mapper<D, E>,
    f5: Mapper<E, U>,
  ): FnBox<(...args: ParamsOf<R>) => U>
  pipe<B, C, D, E, F, U>(
    f1: Mapper<ReturnType<R>, B>,
    f2: Mapper<B, C>,
    f3: Mapper<C, D>,
    f4: Mapper<D, E>,
    f5: Mapper<E, F>,
    f6: Mapper<F, U>,
  ): FnBox<(...args: ParamsOf<R>) => U>
  pipe<B, C, D, E, F, G, U>(
    f1: Mapper<ReturnType<R>, B>,
    f2: Mapper<B, C>,
    f3: Mapper<C, D>,
    f4: Mapper<D, E>,
    f5: Mapper<E, F>,
    f6: Mapper<F, G>,
    f7: Mapper<G, U>,
  ): FnBox<(...args: ParamsOf<R>) => U>
  pipe<B, C, D, E, F, G, H, U>(
    f1: Mapper<ReturnType<R>, B>,
    f2: Mapper<B, C>,
    f3: Mapper<C, D>,
    f4: Mapper<D, E>,
    f5: Mapper<E, F>,
    f6: Mapper<F, G>,
    f7: Mapper<G, H>,
    f8: Mapper<H, U>,
  ): FnBox<(...args: ParamsOf<R>) => U>
  pipe<B, C, D, E, F, G, H, I, U>(
    f1: Mapper<ReturnType<R>, B>,
    f2: Mapper<B, C>,
    f3: Mapper<C, D>,
    f4: Mapper<D, E>,
    f5: Mapper<E, F>,
    f6: Mapper<F, G>,
    f7: Mapper<G, H>,
    f8: Mapper<H, I>,
    f9: Mapper<I, U>,
  ): FnBox<(...args: ParamsOf<R>) => U>
  pipe<B, C, D, E, F, G, H, I, J, U>(
    f1: Mapper<ReturnType<R>, B>,
    f2: Mapper<B, C>,
    f3: Mapper<C, D>,
    f4: Mapper<D, E>,
    f5: Mapper<E, F>,
    f6: Mapper<F, G>,
    f7: Mapper<G, H>,
    f8: Mapper<H, I>,
    f9: Mapper<I, J>,
    f10: Mapper<J, U>,
  ): FnBox<(...args: ParamsOf<R>) => U>
  pipe(...fns: AnyFn[]): FnBox<(...args: ParamsOf<R>) => unknown> {
    const held = this.#callable
    return new FnBox((...args: ParamsOf<R>) => pipeAll(held(...args), ...fns))
  }

  /**
   * Prepends steps right to left — the counterpart of `fn/compose`, with
   * the held function as the last step: `box.compose(g).apply(x)` runs `g`
   * first. Only for a subject that takes one argument, others being optional
   * (see {@link TakesOneArgument}): prepending replaces the whole parameter
   * list. Typed up to ten steps, like `compose`.
   */
  compose<X>(
    this: TakesOneArgument<R> extends string ? TakesOneArgument<R> : FnBox<R>,
    g1: Mapper<X, InputOf<R>>,
  ): FnBox<Mapper<X, ReturnType<R>>>
  compose<X, B>(
    this: TakesOneArgument<R> extends string ? TakesOneArgument<R> : FnBox<R>,
    g1: Mapper<B, InputOf<R>>,
    g2: Mapper<X, B>,
  ): FnBox<Mapper<X, ReturnType<R>>>
  compose<X, B, C>(
    this: TakesOneArgument<R> extends string ? TakesOneArgument<R> : FnBox<R>,
    g1: Mapper<C, InputOf<R>>,
    g2: Mapper<B, C>,
    g3: Mapper<X, B>,
  ): FnBox<Mapper<X, ReturnType<R>>>
  compose<X, B, C, D>(
    this: TakesOneArgument<R> extends string ? TakesOneArgument<R> : FnBox<R>,
    g1: Mapper<D, InputOf<R>>,
    g2: Mapper<C, D>,
    g3: Mapper<B, C>,
    g4: Mapper<X, B>,
  ): FnBox<Mapper<X, ReturnType<R>>>
  compose<X, B, C, D, E>(
    this: TakesOneArgument<R> extends string ? TakesOneArgument<R> : FnBox<R>,
    g1: Mapper<E, InputOf<R>>,
    g2: Mapper<D, E>,
    g3: Mapper<C, D>,
    g4: Mapper<B, C>,
    g5: Mapper<X, B>,
  ): FnBox<Mapper<X, ReturnType<R>>>
  compose<X, B, C, D, E, F>(
    this: TakesOneArgument<R> extends string ? TakesOneArgument<R> : FnBox<R>,
    g1: Mapper<F, InputOf<R>>,
    g2: Mapper<E, F>,
    g3: Mapper<D, E>,
    g4: Mapper<C, D>,
    g5: Mapper<B, C>,
    g6: Mapper<X, B>,
  ): FnBox<Mapper<X, ReturnType<R>>>
  compose<X, B, C, D, E, F, G>(
    this: TakesOneArgument<R> extends string ? TakesOneArgument<R> : FnBox<R>,
    g1: Mapper<G, InputOf<R>>,
    g2: Mapper<F, G>,
    g3: Mapper<E, F>,
    g4: Mapper<D, E>,
    g5: Mapper<C, D>,
    g6: Mapper<B, C>,
    g7: Mapper<X, B>,
  ): FnBox<Mapper<X, ReturnType<R>>>
  compose<X, B, C, D, E, F, G, H>(
    this: TakesOneArgument<R> extends string ? TakesOneArgument<R> : FnBox<R>,
    g1: Mapper<H, InputOf<R>>,
    g2: Mapper<G, H>,
    g3: Mapper<F, G>,
    g4: Mapper<E, F>,
    g5: Mapper<D, E>,
    g6: Mapper<C, D>,
    g7: Mapper<B, C>,
    g8: Mapper<X, B>,
  ): FnBox<Mapper<X, ReturnType<R>>>
  compose<X, B, C, D, E, F, G, H, I>(
    this: TakesOneArgument<R> extends string ? TakesOneArgument<R> : FnBox<R>,
    g1: Mapper<I, InputOf<R>>,
    g2: Mapper<H, I>,
    g3: Mapper<G, H>,
    g4: Mapper<F, G>,
    g5: Mapper<E, F>,
    g6: Mapper<D, E>,
    g7: Mapper<C, D>,
    g8: Mapper<B, C>,
    g9: Mapper<X, B>,
  ): FnBox<Mapper<X, ReturnType<R>>>
  compose<X, B, C, D, E, F, G, H, I, J>(
    this: TakesOneArgument<R> extends string ? TakesOneArgument<R> : FnBox<R>,
    g1: Mapper<J, InputOf<R>>,
    g2: Mapper<I, J>,
    g3: Mapper<H, I>,
    g4: Mapper<G, H>,
    g5: Mapper<F, G>,
    g6: Mapper<E, F>,
    g7: Mapper<D, E>,
    g8: Mapper<C, D>,
    g9: Mapper<B, C>,
    g10: Mapper<X, B>,
  ): FnBox<Mapper<X, ReturnType<R>>>
  compose(this: unknown, ...gns: AnyFn[]): unknown {
    return new FnBox(composeAll((this as FnBox<R>).#held, ...gns))
  }

  /**
   * Lifts the held throwing function into one returning a `Result` — the
   * counterpart of `result/tryCatch`, as a chaining member: `resultify`'s
   * synchronous twin. The default handler keeps a thrown `Error` as it
   * was, wrapping anything else in `ThrownError`; supply one to translate
   * or recover. An `Error` the held function returns passes by the handler as
   * a `Failure`, and joins the error type when the return type names it.
   * Synchronous subjects only (see {@link NotAsync}), and no generator
   * function (see `result/NotAGenerator`). Unlike that of `result/tryCatch`,
   * its signature admits no list of error classes: pass
   * `result/catchOnly(...)` as the handler.
   */
  tryCatch(
    this: RunsNow<R> extends string ? RunsNow<R> : FnBox<R>,
  ): FnBox<(...args: ParamsOf<R>) => Result<ReturnType<R>, Error>>
  tryCatch<E extends Error>(
    this: RunsNow<R> extends string ? RunsNow<R> : FnBox<R>,
    errorHandler: Mapper<unknown, Result<ReturnType<R>, E>>,
  ): FnBox<
    (...args: ParamsOf<R>) => Result<ReturnType<R>, E | ErrorOf<ReturnType<R>>>
  >
  tryCatch<E extends Error>(
    this: RunsNow<R> extends string ? RunsNow<R> : FnBox<R>,
    ...errorHandler: [] | [Mapper<unknown, Result<ReturnType<R>, E>>]
  ): FnBox<
    (...args: ParamsOf<R>) => Result<ReturnType<R>, E | ErrorOf<ReturnType<R>>>
  > {
    const held = (this as FnBox<R>).#callable
    return new FnBox(liftThrows(held, ...errorHandler))
  }

  /** Terminal: runs the held function with its own parameter list. */
  apply(...args: ParamsOf<R>): ReturnType<R> {
    const held = this.#callable
    return held(...args)
  }

  /** Terminal: hands back the held function. */
  unbox(): R
  /**
   * Terminal, folding: applies `fn` to the held function and hands back
   * its result. `unbox(undefined)` is an argument, not a zero-arg call
   * (docs/adr/0003-currying.md), and a compile error.
   */
  unbox<U>(fn: (fn: R) => U): U
  unbox<U>(...fn: [] | [(fn: R) => U]): R | U {
    if (fn.length === 0) {
      return this.#held
    }
    const [fold] = fn
    return fold(this.#held)
  }

  /** Terminal: the held function, as a property read. */
  get fn(): R {
    return this.#held
  }
}

export const Fn = FnBox
