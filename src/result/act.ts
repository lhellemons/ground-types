/* The act family (see CONTEXT.md's Act entry). Not re-exported from
   `./index.ts` yet and reachable through no subpath: the wiring step does
   that and extends the api-surface pins (docs/adr/0005-box-classes.md).
   `./index.ts` will then import this module, so this module imports only
   types from it, and `ifSuccess` and `ifFailure` check for an `Error` with
   the module-private `internal/is-error` guard, the one `isSuccess` and
   `isFailure` use: a runtime import would close a cycle. `act` inspects
   nothing. */

import { curry } from '../fn/index.js'
import { isError } from '../internal/is-error.js'
import type { CurryableMapper } from '../fn/index.js'
import type { Failure, NotAPromise, Result, Success } from './index.js'

/**
 * Acts on the passing value: runs `fn` for its side effect and hands the
 * value back unchanged, `fn`'s return discarded (see CONTEXT.md's Act
 * entry). `fn` receives the whole `Result<T, E>`, either case. The
 * conditional forms are {@link ifSuccess} and {@link ifFailure}.
 *
 * `fn` must resolve synchronously — see `NotAPromise`, which judges `fn`'s
 * declared return type: a callback typed `() => void` can still return a
 * promise, which is discarded unawaited. Deliberate fire-and-forget stays
 * expressible: `act((v) => { void track(v) })`.
 *
 * Curryable: supply `value` to apply now, or omit it for a Mapper — decided
 * by arity, never by inspecting the value (see docs/adr/0003-currying.md).
 * The applied form returns `Result<T, E>`. The unapplied form stays
 * generic and hands back the type it is applied to, whatever `fn` takes:
 * one `act(log)` slots into chains over any error type, and a callback over
 * `Result<Maybe<number>, Invalid>` applies to a value of that type.
 */
export function act<R extends NotAPromise<R>, T, E extends Error>(
  fn: (value: Result<T, E>) => R,
  value: Result<T, E>,
): Result<T, E>
export function act<A, R extends NotAPromise<R>>(
  fn: (value: A) => R,
): <V extends A>(value: V) => V
export function act<T, E extends Error, R extends NotAPromise<R>>(
  fn: (value: Result<T, E>) => R,
  ...value: [] | [Result<T, E>]
): CurryableMapper<Result<T, E>, Result<T, E>> {
  return curry(
    (value: Result<T, E>) => {
      fn(value)
      return value
    },
    ...value,
  )
}

/**
 * Acts only when the value is a `Success`, receiving it — otherwise the
 * `Failure` passes through untouched and `fn` never runs. See {@link act}
 * for the family's contract, and CONTEXT.md's Act entry. A value whose
 * prototype chain cannot be read counts as a `Success`, as `isSuccess`
 * counts it.
 *
 * Curryable: supply `value` to apply now, or omit it for a Mapper — decided
 * by arity, never by inspecting the value (see docs/adr/0003-currying.md).
 */
export function ifSuccess<
  A,
  R extends NotAPromise<R>,
  T extends A,
  E extends Error,
>(fn: (value: A) => R, value: Result<T, E>): Result<T, E>
export function ifSuccess<A, R extends NotAPromise<R>>(
  fn: (value: A) => R,
): <T extends A, E extends Error = Error>(value: Result<T, E>) => Result<T, E>
export function ifSuccess<T, E extends Error, R extends NotAPromise<R>>(
  fn: (value: Success<T, E>) => R,
  ...value: [] | [Result<T, E>]
): CurryableMapper<Result<T, E>, Result<T, E>> {
  return curry(
    (value: Result<T, E>) => {
      if (!isError(value)) {
        fn(value)
      }
      return value
    },
    ...value,
  )
}

/**
 * Acts only when the value is a `Failure`, receiving its error — otherwise
 * the `Success` passes through untouched and `fn` never runs. The error
 * parameter narrows like `mapError`'s: a handler for an error class the
 * chain cannot carry is a compile error. See {@link act} for the family's
 * contract, and CONTEXT.md's Act entry. A value whose prototype chain
 * cannot be read counts as a `Success`, as `isFailure` counts it.
 *
 * Curryable: supply `value` to apply now, or omit it for a Mapper — decided
 * by arity, never by inspecting the value (see docs/adr/0003-currying.md).
 */
export function ifFailure<
  A extends Error,
  R extends NotAPromise<R>,
  T,
  E extends A,
>(fn: (error: A) => R, value: Result<T, E>): Result<T, E>
export function ifFailure<A extends Error, R extends NotAPromise<R>>(
  fn: (error: A) => R,
): <T, E extends A>(value: Result<T, E>) => Result<T, E>
export function ifFailure<T, E extends Error, R extends NotAPromise<R>>(
  fn: (error: Failure<T, E>) => R,
  ...value: [] | [Result<T, E>]
): CurryableMapper<Result<T, E>, Result<T, E>> {
  return curry(
    (value: Result<T, E>) => {
      if (isError(value)) {
        fn(value)
      }
      return value
    },
    ...value,
  )
}
