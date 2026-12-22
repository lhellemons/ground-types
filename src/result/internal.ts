/* Module-private inference machinery shared by `/result` and `/result/box`.
   This file is deliberately absent from the package's exports map: it ships
   in `dist` so declaration emit can reference it, but a consumer cannot
   import it. Keeping the phantom-handle symbols and the `ValueOf`/`ErrorOf`
   readers here — rather than exporting them from `/result` — is what lets
   the Box class restate member types without widening the public surface. */

import type { NotPossiblyAnError } from './index.js'

/* Inference handles. `Success`'s value sits behind a conditional type and
   `Failure`'s error behind an intersection, and TypeScript can infer through
   neither — which is why combinators that tried to pattern-match `Result<U, E>`
   at an inference site silently produced `unknown`. These optional markers give
   `ValueOf`/`ErrorOf` a plain position to `infer` from. Like `Result`'s
   `_phantom` they are compile-time only and never present on a value. */
export declare const _value: unique symbol
export declare const _error: unique symbol

/**
 * Recovers the value type carried by a `Success` arm, discarding any
 * `Failure` arms. Used to type a combinator's output from whatever its
 * callback actually returned, rather than inferring into `Result<U, E>`.
 */
export type ValueOf<R> =
  Exclude<R, Error> extends infer S
    ? S extends { readonly [_value]?: infer U }
      ? // A plain value carries no `_value` handle, so `U` infers as
        // `unknown`; fall back to the value's own type. Without this a
        // callback that cannot fail loses its Success type entirely.
        unknown extends U
        ? S
        : U
      : S
    : never

/**
 * Recovers the `Error` type carried by a `Failure` arm, if any.
 * Mirrors {@link ValueOf}'s fallback: a callback may return a raw `Error`
 * subclass instead of routing it through `failure()`, and that arm carries
 * no `_error` handle — without the fallback it would be dropped from the
 * error union entirely.
 */
export type ErrorOf<R> =
  Extract<R, Error> extends infer S
    ? S extends Error
      ? // A raw `Error` subclass matches neither the `_error` handle (weak
        // type detection rejects it — it shares no property with the marker)
        // nor `infer F`, so every path that isn't a real handle falls back
        // to `S`, which `Extract` already proved is an `Error`.
        S extends { readonly [_error]?: infer F }
        ? unknown extends F
          ? S
          : F extends Error
            ? F
            : S
        : S
      : never
    : never

/* Rejects a `build` that always returns an `Error`, with `map`'s message.
   `never` (a `build` that always throws) and `any` are not rejected, and
   neither is a type parameter whose constraint is no `Error`. */
export type NotOnlyAnError<R> =
  IsOnlyAnError<R> extends true
    ? 'A Success can never be an Error — see docs/adr/0001-unboxed-maybe-and-result.md'
    : unknown

type IsOnlyAnError<R> = [R] extends [never]
  ? false
  : IsAny<R> extends true
    ? false
    : [R] extends [Error]
      ? true
      : false

/* Whether `T` is `any`: only `any` makes a distributive conditional take
   both branches. Written without `T` in an intersection, which a type
   parameter's constraint on itself may not hold. */
export type IsAny<T> = boolean extends (T extends never ? true : false)
  ? true
  : false

/* The error type of a `collect` part, or of what a `collect` `build`
   returns: its `Failure` arms through `ErrorOf`, and `Error` when its plain
   arms (those that are neither an `Error` nor a marked `Success`) may hold
   an `Error`, as `NotPossiblyAnError` judges them. The alias is a
   conditional type, not a union, so hovers and errors name the error
   classes, not `PartError`. */
export type PartError<M> =
  IsAny<M> extends true
    ? ErrorOf<M>
    : [PlainArms<M>] extends [never]
      ? ErrorOf<M>
      : unknown extends NotPossiblyAnError<PlainArms<M>>
        ? ErrorOf<M>
        : ErrorOf<M> | Error

/* The arms of `M` that are neither an `Error` nor a marked `Success`. */
type PlainArms<M> =
  Exclude<M, Error> extends infer S
    ? S extends unknown
      ? typeof _value extends DeclaredKeys<S>
        ? never
        : S
      : never
    : never

/* The keys of `S`, without those of a symbol index signature, which
   `keyof` reads as every symbol, the marker's included. */
type DeclaredKeys<S> = symbol extends keyof S
  ? keyof { [K in keyof S as symbol extends K ? never : K]: S[K] }
  : keyof S
