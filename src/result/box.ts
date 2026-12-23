/* The class is declared privately and exported as a value binding only, so
   the instance type has no spellable name: `Result` in type position
   resolves to the unboxed alias below. Only `export const` plus a locally
   declared type alias produces that split — the tidier-looking matched
   export clauses fail, and fail in the direction that hands the *class* the
   type meaning. See docs/adr/0005-box-classes.md. */

import { act, ifFailure, ifSuccess } from './act.js'
import {
  andThen,
  assertSuccess,
  attempt,
  collect,
  failure,
  fallback,
  fromMaybe,
  isFailure,
  isSuccess,
  map,
  mapError,
  orElse,
  result,
} from './index.js'
import type {
  AttemptGuard,
  Collected,
  CollectGuard,
  ErrorArmFor,
  ErrorArmOf,
  Failed,
  Failure,
  NotAGenerator,
  NotAPromise,
  NotAResult,
  NotPossiblyAnError,
  Parts,
  PartsGuard,
  Result as ResultValue,
  Success,
  Take,
} from './index.js'
/* Module-private inference machinery, shared with `./index.ts` through a
   module deliberately absent from the exports map — which is what lets this
   class restate member types without widening the public surface. */
import type { ErrorOf, NotOnlyAnError, PartError, ValueOf } from './internal.js'

/**
 * The unboxed type, under the capitalised name: `Result<T, E>` written in
 * type position is `./index.js`'s `Result<T, E>`, never the Box. One name,
 * both meanings — the class below in value position, this alias in type
 * position.
 */
export type Result<T, E extends Error = Error> = import('./index.js').Result<
  T,
  E
>

/**
 * Refuses a `Result.success` value whose type may be an `Error`, surfacing
 * the diagnostic as a readable string naming `Result.from`: the Box's
 * wording of `/result`'s `NotPossiblyAnError`, which judges the type, not
 * the value, and whose known limits it shares
 * (docs/adr/0001-unboxed-maybe-and-result.md).
 */
export type NotPossiblyAnErrorBox<T> =
  NotPossiblyAnError<T> extends string
    ? 'This value may be an Error — box it with Result.from(), not Result.success()'
    : unknown

/**
 * The Result Box: a transient chain builder over an unboxed `Result` (see
 * CONTEXT.md's Box entry). Enter through a static factory, chain, and leave
 * through a terminal — `unbox()` or `.result`. A Box is parameterised by
 * the unboxed type it holds, so recovery tracking is free — after
 * `orElse`/`fallback` the Box holds a `Success` and the terminal says so —
 * and the error union accumulates exactly the arms the links contribute
 * (docs/adr/0005-box-classes.md).
 */
class ResultBox<R> {
  readonly #held: R

  /* Instances come only from the static factories. */
  private constructor(held: R) {
    this.#held = held
  }

  /* The held value, typed as the `Result` the `/result` functions take:
     the checker cannot relate an unresolved `R` to one. */
  get #result(): ResultValue<ValueOf<R>, ErrorOf<R>> {
    return this.#held as ResultValue<ValueOf<R>, ErrorOf<R>>
  }

  /**
   * Boxes a value-or-error: the counterpart of `result()`, both arms, with
   * the same signature. Without type arguments the value's type splits
   * into the arms: `Error` members go to the error arm, the rest to the
   * value arm, and any member that may hide an Error keeps a plain `Error`
   * in the error arm. With two explicit type arguments `from<T, E>` takes a
   * `T | E`: the value arm is `T` without its `Error` members, and the error
   * arm is `E`. For a `Result` already in hand — a factory's output, say — use
   * {@link box}: handed a whole object-valued `Result`, `from` lands its
   * `Success` half in the value arm and the result comes back nested.
   * Passed bare as a callback to `map` on a single array type or `then` on
   * a single promise type, of a concrete type that is not itself a Promise
   * (`values.map(Result.from)`), it infers and checks like a direct call; the
   * exceptions are listed in docs/adr/0001-unboxed-maybe-and-result.md.
   */
  static from<V, E extends Error = ErrorArmOf<V>>(
    value: V | NoInfer<E>,
  ): ResultBox<ResultValue<Exclude<V, Error>, ErrorArmFor<E>>> {
    return new ResultBox(result<V, E>(value))
  }

  /**
   * @deprecated a Box is already boxed — chain on it directly. Handed an
   * instance that carries the Result Box's private field, `box` throws a
   * `TypeError`; a Proxy around one carries no such field and is held as
   * a value.
   */
  static box(value: ResultBox<unknown>): never
  /**
   * Boxes a `Result` already in hand — a factory's output, a combinator
   * chain's result — with both arms exact and no type arguments needed.
   * The way in {@link from} cannot be for a whole object-valued `Result`.
   * Exactness is promised for a `Result` only. A raw value may compile, and
   * is then held as whatever inference makes of it. For example,
   * `Result.box(5)` holds `Result<5, Error>` where `Result.from(5)` holds
   * `Result<number, never>`, while `{ id: string }` and `void` are held as
   * `from` holds them, with an `Error` arm. A value whose type fits `Error`
   * is held as a `Failure` of itself, be it an `Error` subclass
   * (`Result.box(other)` holds `Failure<Other, Other>` where `from` holds
   * `Failure<never, Other>`) or a plain object of that shape
   * (`{ name: 'Error', message: 'invalid' }`), which is a `Success` at run
   * time. An `any` stays `any`. An `unknown` value and some unions
   * (`string | number`) do not compile, while others (`boolean`) do. Explicit
   * type arguments supply the arms instead:
   * `Result.box<{ id: number }, never>(value)` holds no error arm, even if
   * the `{ id: number }` it is given is an `Error`. Use `from` for a raw
   * value. A `Success` narrowed out of a `Result` whose value type has a
   * nullish member is held with that whole value type
   * (docs/adr/0005-box-classes.md). `Result` has the only `box`.
   */
  static box<T, E extends Error>(
    value: ResultValue<T, E>,
  ): ResultBox<ResultValue<T, E>>
  static box<T, E extends Error>(
    value: ResultBox<unknown> | ResultValue<T, E>,
  ): ResultBox<ResultValue<T, E>> {
    if (ResultBox.#isBox(value)) {
      throw new TypeError(
        'Result.box takes a Result, not a Result Box — chain on the Box directly',
      )
    }
    return new ResultBox(value)
  }

  /* Whether `value` is a Result Box, by its private field: no trap of a
     Proxy and no `Symbol.hasInstance` is consulted. */
  static #isBox(value: unknown): value is ResultBox<unknown> {
    return (
      ((typeof value === 'object' && value !== null) ||
        typeof value === 'function') &&
      #held in value
    )
  }

  /**
   * Boxes a known-good value as a `Success` — the counterpart of
   * `result/success`. Seeds `E = never`, as `result/success` does, so a
   * chain's error union holds exactly what its links contribute
   * (docs/adr/0005-box-classes.md). A value whose type may be an `Error`
   * is refused with {@link NotPossiblyAnErrorBox}'s message naming
   * {@link from}. The guard judges the type, an explicit type argument
   * included, so an `Error` behind `any`, behind `void` (the return of a
   * callback typed `() => void`, whose own return type is not checked) or
   * behind an object type that a plain `Error` does not fit but an `Error`
   * subclass can is not refused:
   * `Result.success<{ id: number }>(new Other())` compiles.
   */
  static success<T extends NotPossiblyAnErrorBox<T>, E extends Error = never>(
    value: T,
  ): ResultBox<Success<T, NoInfer<E>>> {
    /* The guard above is `success`'s, worded for the Box, but the checker
       cannot relate the two constraints for an unresolved `T`, so the
       value is marked here as `success` marks it, with a cast. */
    return new ResultBox(value as Success<T, E>)
  }

  /**
   * Boxes a known error as a `Failure` — the counterpart of
   * `result/failure`: error-first, phantom `T` defaulting to `never`. A Box
   * holding only a `Failure` has no value type to recover to, whatever
   * `T` is: `orElse` and `fallback` on it cannot produce a value, and
   * recovery goes through `mapError` (docs/adr/0005-box-classes.md).
   */
  static failure<E extends Error, T = never>(
    error: E,
  ): ResultBox<Failure<NoInfer<T>, E>> {
    return new ResultBox(failure<E, T>(error))
  }

  /**
   * Boxes a `Maybe`, replacing `undefined` with the supplied error and
   * otherwise holding the value as {@link from} would, so a `Just` that
   * holds an `Error` is held as a `Failure` — the counterpart of
   * `result/fromMaybe`, applied at once, never curried.
   */
  static fromMaybe<T, E extends Error>(
    error: E,
    value: T | undefined,
  ): ResultBox<ResultValue<T, E>> {
    return new ResultBox(fromMaybe(error, value))
  }

  /**
   * Fans several parts in and boxes the outcome — the counterpart of
   * `result/collect`, with the same signatures, whose docblock is the full
   * contract. The Box holds the first `Failure` among the parts, or a
   * `Success` holding the parts with every member unboxed. With `build`,
   * `build` runs on those unboxed parts and the Box holds what it returns,
   * a plain value or a `Result`.
   *
   * A part whose type an `Error` subclass fits (an object type such as
   * `{ id: number }`), or a part typed `void` (the return of a callback
   * typed `() => void`, whose own return type is not checked, so an `Error`
   * can come back through it), can carry a `Failure` outside the held error
   * arm: the type puts it in the value arm, while at run time it is still a
   * `Failure`. A part typed `object` adds `Error` to the error arm instead,
   * and so does a `build` return typed `object`. A `build` return typed
   * `void` or `{ id: number }` can carry one outside the error arm.
   *
   * A whole parts object typed `{ id: number }` can itself be an `Error`,
   * which the held type does not say. Its own string-keyed properties,
   * enumerable or not, are read first, as for any parts object: the first
   * that is an `Error`, such as its `cause`, is the `Failure` the Box
   * holds, and `build` does not run. With no such property the Box holds
   * the object itself, a `Failure`, or, with `build`, what `build` returns
   * for it.
   *
   * Declare the failures you intend in the error arm, and keep value types
   * clear of types an `Error` subclass fits. A `Result` annotation alone
   * is not enough: `success(value)` of a `{ id: number }` that is an
   * `Error` fits `Result<{ id: number }, Invalid>`, where `result(value)`
   * keeps an `Error` arm. Hand over an object of parts made for the call, not a
   * value of such a type. {@link attempt} is the imperative counterpart.
   */
  static collect<P extends Parts & CollectGuard<P>>(
    parts: P,
  ): ResultBox<ResultValue<Collected<P>, Failed<P>>>
  static collect<
    P extends Parts & PartsGuard<P>,
    R extends NotAPromise<R> & NotAGenerator<R> & NotOnlyAnError<R>,
  >(
    parts: P,
    build: (parts: Collected<P>) => R,
  ): ResultBox<ResultValue<ValueOf<R>, Failed<P> | PartError<R>>>
  static collect(
    parts: Parts,
    ...build: [] | [(parts: never) => unknown]
  ): unknown {
    /* Forwarded with its arity, which `collect` checks, and without a
       spread, which would run the replaceable array iterator. */
    const forward: (parts: Parts, ...build: unknown[]) => unknown = collect
    return new ResultBox(
      build.length === 0 ? forward(parts) : forward(parts, build[0]),
    )
  }

  /**
   * Runs `body`, which unboxes Results with `take`, and boxes the outcome —
   * the counterpart of `result/attempt`, with the same signature, whose
   * docblock is the full contract. The Box holds the `Failure` that this
   * attempt's own `take` met, or the body's value as a `Success`; a leave
   * of another attempt's `take`, and any other throw, passes through. A
   * part handed to `take` typed `object`, which an `Error` subclass fits,
   * or `void` (the return of a callback typed `() => void`, whose own
   * return type is not checked) can carry a `Failure` outside `E`: the type
   * puts it under `E`, while at run time it is a `Failure` of another
   * error. A body return typed as an object type an `Error` subclass fits,
   * such as `{ id: number }`, or `void` (a body typed `() => void`; an
   * `object` return is refused) can carry a `Failure` the type puts in the
   * value arm, while at run time it is still a `Failure`. Hand `take` Results that declare their failures in the
   * error arm and whose value types no `Error` fits, since a `Result`
   * annotation alone does not rule out a hidden one (see {@link collect}),
   * and return a type no `Error` fits. {@link collect} is the declarative
   * counterpart.
   */
  static attempt<T extends AttemptGuard<T>, E extends Error = Error>(
    body: (take: Take<E>) => T,
  ): ResultBox<ResultValue<T, E>> {
    return new ResultBox(attempt<T, E>(body))
  }

  /** @deprecated `isSuccess` asks about a value, not a Box — use `box.isSuccess()`. */
  static isSuccess(value: ResultBox<unknown>): never
  /** Type guard over an unboxed value — the counterpart of `result/isSuccess`. */
  static isSuccess<T, E extends Error = Error>(
    value: ResultValue<T, E>,
  ): value is Success<T, E>
  static isSuccess<T, E extends Error = Error>(
    value: ResultBox<unknown> | ResultValue<T, E>,
  ): boolean {
    return isSuccess(value as ResultValue<T, E>)
  }

  /** @deprecated `isFailure` asks about a value, not a Box — use `box.isFailure()`. */
  static isFailure(value: ResultBox<unknown>): never
  /** Type guard over an unboxed value — the counterpart of `result/isFailure`. */
  static isFailure<T, E extends Error = Error>(
    value: ResultValue<T, E>,
  ): value is Failure<T, E>
  static isFailure<T, E extends Error = Error>(
    value: ResultBox<unknown> | ResultValue<T, E>,
  ): boolean {
    return isFailure(value as ResultValue<T, E>)
  }

  /**
   * Asserts an unboxed value is a `Success`, returning it or throwing the
   * carried `Error` — the counterpart of `result/assertSuccess`.
   */
  static assertSuccess<T, E extends Error = Error>(
    value: T | E,
  ): Success<T, E> {
    return assertSuccess<T, E>(value)
  }

  /**
   * Instance predicate: narrows this Box to one holding a `Success`.
   * Applies in the guarded branch only — `else` does not narrow; use
   * {@link isFailure} there.
   */
  isSuccess(): this is ResultBox<Exclude<R, Error>> {
    return isSuccess(this.#result)
  }

  /** Instance predicate: narrows this Box to one holding a `Failure`. */
  isFailure(): this is ResultBox<Extract<R, Error>> {
    return isFailure(this.#result)
  }

  /**
   * Asserts the held value is a `Success`, so the chain continues over
   * one — the counterpart of `result/assertSuccess`, as a chaining member
   * rather than a terminal.
   */
  assertSuccess(): ResultBox<Success<ValueOf<R>, ErrorOf<R>>> {
    return new ResultBox(assertSuccess(this.#result))
  }

  /**
   * Applies `fn` in the success channel, passing a held `Failure`
   * through — the counterpart of `result/map`. `fn` must return a plain,
   * already-resolved value: not a `Result` (use {@link andThen}) and not a
   * `Promise` (see `NotAResult`).
   */
  map<U extends NotAResult<U>>(
    fn: (value: ValueOf<R>) => U,
  ): ResultBox<ResultValue<U, ErrorOf<R>>> {
    return new ResultBox(map(fn, this.#result))
  }

  /**
   * Chains a second fallible step: `fn` itself returns a `Result`, and its
   * failure arm joins the held error union — the counterpart of
   * `result/andThen`.
   */
  andThen<U extends NotAPromise<U>>(
    fn: (value: ValueOf<R>) => U,
  ): ResultBox<ResultValue<ValueOf<U>, ErrorOf<R> | ErrorOf<U>>> {
    return new ResultBox(andThen(fn, this.#result))
  }

  /**
   * Applies `fn` in the failure channel, passing a held `Success`
   * through — the counterpart of `result/mapError`. `fn` returns a whole
   * `Result`, so it may recover; the held type tracks the arms `fn`
   * actually has.
   */
  mapError<S extends NotAPromise<S>>(
    fn: (error: ErrorOf<R>) => S,
  ): ResultBox<ResultValue<ValueOf<R> | ValueOf<S>, ErrorOf<S>>> {
    return new ResultBox(mapError(fn, this.#result))
  }

  /**
   * Substitutes an eager default for a held `Failure`, so the Box holds a
   * `Success` and says so — the counterpart of `result/orElse`.
   */
  orElse(defaultValue: ValueOf<R>): ResultBox<Success<ValueOf<R>, ErrorOf<R>>> {
    return new ResultBox(orElse(defaultValue, this.#result))
  }

  /**
   * Lazy counterpart of {@link orElse}: `fn` receives the held `Failure`
   * and must produce a `Success` — the counterpart of `result/fallback`.
   */
  fallback(
    fn: (
      error: Failure<ValueOf<R>, ErrorOf<R>>,
    ) => Success<ValueOf<R>, ErrorOf<R>>,
  ): ResultBox<Success<ValueOf<R>, ErrorOf<R>>> {
    return new ResultBox(fallback(fn, this.#result))
  }

  /**
   * Acts on the whole held value — runs `fn` for its side effect and hands
   * this Box back unchanged, return value discarded (see CONTEXT.md's Act
   * entry). The counterpart of `result/act`. `fn` must resolve
   * synchronously; a return type with a thenable arm is a compile error,
   * judged on `fn`'s declared type, so a callback typed `() => void` can
   * still return a promise, which is discarded unawaited.
   */
  act<S extends NotAPromise<S>>(fn: (value: R) => S): this {
    act(fn)(this.#held)
    return this
  }

  /** Acts only when the held value is a `Success`, receiving it. */
  ifSuccess<S extends NotAPromise<S>>(fn: (value: ValueOf<R>) => S): this {
    ifSuccess(fn, this.#result)
    return this
  }

  /** Acts only when the held value is a `Failure`, receiving its error. */
  ifFailure<S extends NotAPromise<S>>(fn: (error: ErrorOf<R>) => S): this {
    ifFailure(fn, this.#result)
    return this
  }

  /** Terminal: hands back the held unboxed value. */
  unbox(): R
  /**
   * Terminal, folding: applies `fn` to the held value and hands back its
   * result. `unbox(undefined)` is an argument, not a zero-arg call
   * (docs/adr/0003-currying.md), and a compile error.
   */
  unbox<U>(fn: (value: R) => U): U
  unbox<U>(...fn: [] | [(value: R) => U]): R | U {
    if (fn.length === 0) {
      return this.#held
    }
    const [fold] = fn
    return fold(this.#held)
  }

  /** Terminal: the held unboxed value, as a property read. */
  get result(): R {
    return this.#held
  }
}

export const Result = ResultBox
