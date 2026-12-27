/* The class is declared privately and exported as a value binding only, so
   the instance type has no spellable name: `Maybe` in type position resolves
   to the unboxed alias below. Only `export const` plus a locally declared
   type alias produces that split — the tidier-looking matched export clauses
   (`export { MaybeBox as Maybe }` + `export type { ... as Maybe }`) fail,
   and fail in the direction that hands the *class* the type meaning. See
   docs/adr/0005-box-classes.md. */

import { act, ifJust, ifNothing } from './act.js'
import {
  andThen,
  assertJust,
  fallback,
  fromNullable,
  fromResult,
  isJust,
  isNothing,
  just,
  map,
  maybe,
  nothing,
  orElse,
} from './index.js'
import type { Just, Nothing } from './index.js'
import type { NotAPromise, Result } from '../result/index.js'

/**
 * The unboxed type, under the capitalised name: `Maybe<T>` written in type
 * position is `./index.js`'s `Maybe<T>`, never the Box. One name, both
 * meanings — the class below in value position, this alias in type
 * position.
 */
export type Maybe<T> = import('./index.js').Maybe<T>

/**
 * The held type's `Just` arm. A held type that does not split into
 * arms — `unknown`, or `void` — reads as `{} | null`, every value but
 * `undefined`; `any` stays `any`. Distributive over `R`, as `Exclude` is
 * (docs/adr/0005-box-classes.md, the 2026-12-27 amendment).
 */
type JustArm<R> = R extends undefined
  ? never
  : R extends NonNullable<unknown> | null
    ? R
    : R & (NonNullable<unknown> | null)

/** The held type when it is provably present. */
type Present<R> = Just<JustArm<R>>

/**
 * The held type's `Nothing` arm: `undefined` when the held type admits
 * `undefined` (a `Maybe`, `unknown`, `any`, `void`), `never` otherwise.
 */
type NothingArm<R> = R extends undefined
  ? undefined
  : R extends NonNullable<unknown> | null
    ? never
    : undefined

/**
 * What `map`/`andThen` hold afterwards: the callback's return joined with
 * whatever `Nothing` arm the input still had — so mapping a Box known to
 * hold a `Just` adds no `Nothing` arm of its own, and mapping a known
 * `Nothing` holds `undefined` whatever the callback's type.
 */
type Mapped<R, U> = [JustArm<R>] extends [never] ? undefined : U | NothingArm<R>

/**
 * The Maybe Box: a transient chain builder over an unboxed `Maybe` (see
 * CONTEXT.md's Box entry). Enter through a static factory, chain, and leave
 * through a terminal — `unbox()` or `.value`. A Box is parameterised by the
 * unboxed type it holds, so every member's return type is its `/maybe`
 * counterpart's, or a narrowing of it, except for a value known to be
 * absent (wart 12), and never stores or travels: everything stored or
 * passed stays unboxed (docs/adr/0005-box-classes.md).
 */
class MaybeBox<R> {
  readonly #held: R

  /* Instances come only from the static factories. */
  private constructor(held: R) {
    this.#held = held
  }

  /* The held value, typed as the `Maybe` the `/maybe` functions take: the
     checker cannot relate an unresolved `R` to one. */
  get #maybe(): Maybe<JustArm<R>> {
    return this.#held as Maybe<JustArm<R>>
  }

  /** Boxes a value typed `undefined` alone as a known `Nothing`. */
  static from(value: undefined): MaybeBox<undefined>
  /** Boxes a possibly-absent value: the counterpart of `maybe()`. */
  static from<T>(value: T | undefined): MaybeBox<Maybe<T>>
  static from<T>(value: T | undefined): MaybeBox<Maybe<T>> {
    return new MaybeBox(maybe(value))
  }

  /** Boxes a value typed `null` or `undefined` alone as a known `Nothing`. */
  static fromNullable(value: null | undefined): MaybeBox<undefined>
  /**
   * Boxes a value from a null-convention API, folding `null` into
   * `Nothing` — the counterpart of `maybe/fromNullable`.
   */
  static fromNullable<T>(
    value: T | null | undefined,
  ): MaybeBox<Maybe<NonNullable<T>>>
  static fromNullable<T>(
    value: T | null | undefined,
  ): MaybeBox<Maybe<NonNullable<T>>> {
    return new MaybeBox(fromNullable(value))
  }

  /**
   * Boxes a value typed `undefined` alone as a known `Nothing`: it is not
   * a `Just`, whatever the call says.
   */
  static just(value: undefined): MaybeBox<undefined>
  /** Boxes a known-present value as a `Just` — the counterpart of `just`. */
  static just<T>(value: T): MaybeBox<Just<T>>
  static just<T>(value: T): MaybeBox<Just<T>> {
    return new MaybeBox(just(value))
  }

  /**
   * Boxes the absent case for a given `T`. Holds `Maybe<T>`, not
   * `Nothing<T>` — `Nothing<T>` erases its `T`, which would leave
   * `orElse`/`fallback` uncallable on the result.
   */
  static nothing<T>(): MaybeBox<Maybe<T>> {
    return new MaybeBox<Maybe<T>>(nothing<T>())
  }

  /**
   * Boxes a `Result` whose Success arm can only be `undefined`, or that has
   * none, as a known `Nothing`.
   */
  static fromResult<E extends Error = Error>(
    value: Result<undefined, E>,
  ): MaybeBox<undefined>
  /**
   * Boxes a `Result`, discarding the error — the counterpart of
   * `maybe/fromResult`, with the same `Error` check. It asks for
   * `Error.prototype` on the prototype chain, so a plain object with an
   * `Error`'s shape (`{ name, message }`), which fits the error arm's
   * type, is held as a `Just` (docs/adr/0005-box-classes.md).
   */
  static fromResult<T, E extends Error = Error>(
    value: Result<T, E>,
  ): MaybeBox<Maybe<T>>
  static fromResult<T, E extends Error = Error>(
    value: Result<T, E>,
  ): MaybeBox<Maybe<T>> {
    return new MaybeBox(fromResult(value))
  }

  /** @deprecated `isJust` asks about a value, not a Box — use `box.isJust()`. */
  static isJust(value: MaybeBox<unknown>): never
  /** Type guard over an unboxed value — the counterpart of `maybe/isJust`. */
  static isJust<T>(value: Maybe<T>): value is Just<T>
  static isJust<T>(value: MaybeBox<unknown> | Maybe<T>): boolean {
    return isJust(value as Maybe<T>)
  }

  /** @deprecated `isNothing` asks about a value, not a Box — use `box.isNothing()`. */
  static isNothing(value: MaybeBox<unknown>): never
  /** Type guard over an unboxed value — the counterpart of `maybe/isNothing`. */
  static isNothing<T>(value: Maybe<T>): value is Nothing<T>
  static isNothing<T>(value: MaybeBox<unknown> | Maybe<T>): boolean {
    return isNothing(value as Maybe<T>)
  }

  /**
   * Asserts an unboxed value is present, returning it as a `Just` or
   * throwing — the counterpart of `maybe/assertJust`.
   */
  static assertJust<T>(value: Maybe<T>, message?: string): Just<T> {
    return assertJust(value, message)
  }

  /**
   * Applies `fn` to a held `Just`, passing a held `Nothing` through — the
   * counterpart of `maybe/map`, tracking the held arms: a Box holding a
   * `Just` maps to a Box holding exactly what `fn` returns, with no
   * `Nothing` arm added.
   */
  map<U extends NotAPromise<U>>(
    fn: (value: Present<R>) => U,
  ): MaybeBox<Mapped<R, U>> {
    return new MaybeBox(map(fn, this.#maybe) as Mapped<R, U>)
  }

  /**
   * The linear-chaining form, kept for symmetry with the Result Box —
   * the counterpart of `maybe/andThen`, and like it a `map` in all but
   * name: nothing ever flattens
   * (docs/adr/0001-unboxed-maybe-and-result.md).
   */
  andThen<U extends NotAPromise<U>>(
    fn: (value: Present<R>) => U,
  ): MaybeBox<Mapped<R, U>> {
    return new MaybeBox(andThen(fn, this.#maybe) as Mapped<R, U>)
  }

  /**
   * Substitutes an eager default for a held `Nothing`, so the Box holds a
   * `Just` and says so — the counterpart of `maybe/orElse`.
   */
  orElse(defaultValue: Present<R>): MaybeBox<Present<R>> {
    return new MaybeBox(orElse<JustArm<R>>(defaultValue, this.#maybe))
  }

  /**
   * Lazy counterpart of {@link orElse}: `fn` runs only when the held value
   * is `Nothing` — the counterpart of `maybe/fallback`.
   */
  fallback(fn: () => Present<R>): MaybeBox<Present<R>> {
    return new MaybeBox(fallback<JustArm<R>>(fn, this.#maybe))
  }

  /**
   * Asserts the held value is present, so the chain continues over a
   * `Just` — the counterpart of `maybe/assertJust`, as a chaining member
   * rather than a terminal.
   */
  assertJust(message?: string): MaybeBox<Present<R>> {
    return new MaybeBox(assertJust(this.#maybe, message))
  }

  /**
   * Instance predicate: narrows this Box to one holding a `Just`. Applies
   * in the guarded branch only — `else` does not narrow; use
   * {@link isNothing} there.
   */
  isJust(): this is MaybeBox<JustArm<R>> {
    return isJust(this.#maybe)
  }

  /** Instance predicate: narrows this Box to one holding a `Nothing`. */
  isNothing(): this is MaybeBox<NothingArm<R>> {
    return isNothing(this.#maybe)
  }

  /**
   * Acts on the whole held value — runs `fn` for its side effect and hands
   * this Box back unchanged, return value discarded (see CONTEXT.md's Act
   * entry). The counterpart of `maybe/act`. `fn` must resolve
   * synchronously; a thenable return is a compile error.
   */
  act<S extends NotAPromise<S>>(fn: (value: R) => S): this {
    act(fn as (value: unknown) => S, this.#held)
    return this
  }

  /** Acts only when the held value is a `Just`, receiving it. */
  ifJust<S extends NotAPromise<S>>(fn: (value: Present<R>) => S): this {
    ifJust(fn as (value: JustArm<R>) => S, this.#maybe)
    return this
  }

  /**
   * Acts only when the held value is `Nothing`. The callback takes no
   * argument — a `Nothing` carries nothing to inspect.
   */
  ifNothing<S extends NotAPromise<S>>(fn: () => S): this {
    ifNothing(fn, this.#maybe)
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
  get value(): R {
    return this.#held
  }
}

export const Maybe = MaybeBox
