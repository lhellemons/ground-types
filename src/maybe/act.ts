/* The act family (see CONTEXT.md's Act entry). Not re-exported from
   `./index.ts` yet and reachable through no subpath: the wiring step does
   that (docs/adr/0005-box-classes.md). `./index.ts` will then import this
   module, so this module imports only types from it and spells its
   `undefined` checks out rather than calling `isJust`: a runtime import
   would close a cycle. */

import { curry } from '../fn/index.js'
import type { CurryableMapper } from '../fn/index.js'
import type { Just, Maybe } from './index.js'
import type { NotAPromise } from '../result/index.js'

/**
 * Acts on the passing value: runs `fn` for its side effect and hands the
 * value back unchanged, `fn`'s return discarded (see CONTEXT.md's Act
 * entry). `fn` receives the whole `Maybe<T>`, either case. The conditional
 * forms are {@link ifJust} and {@link ifNothing}.
 *
 * `fn` must resolve synchronously — see `NotAPromise`. Deliberate
 * fire-and-forget stays expressible: `act((v) => { void track(v) })`.
 *
 * Curryable: supply `value` to apply now, or omit it for a Mapper — decided
 * by arity, never by inspecting the value (see docs/adr/0003-currying.md).
 * Unlike `map`'s, the unapplied form stays generic: `T` binds at the
 * eventual application, so one `act(log)` slots into chains over any
 * `Maybe`.
 *
 * In all three functions `T` is inferred, and an expression whose type is
 * `undefined` alone (`nothing<number>()`, or a `Maybe` variable narrowed to
 * it by assignment) can leave nothing to infer it from, as under a callback
 * that takes `unknown`. The unapplied form then refuses the value, and the
 * applied form returns it typed `never`. Pass `maybe<number>(undefined)`
 * instead, or name `T` where the Mapper is applied:
 * `act(log)<number>(missing)`.
 */
export function act<R extends NotAPromise<R>, T>(
  fn: (value: Maybe<T>) => R,
  value: T | undefined,
): Maybe<T>
export function act<A, R extends NotAPromise<R>>(
  fn: (value: A) => R,
): <T>(value: Maybe<T> & A) => Maybe<T>
export function act<T, R extends NotAPromise<R>>(
  fn: (value: Maybe<T>) => R,
  ...value: [] | [Maybe<T>]
): CurryableMapper<Maybe<T>, Maybe<T>> {
  return curry(
    (value: Maybe<T>) => {
      fn(value)
      return value
    },
    ...value,
  )
}

/**
 * Acts only when the value is a `Just`, receiving it — otherwise the
 * `Nothing` passes through untouched and `fn` never runs. See {@link act}
 * for the family's contract, and CONTEXT.md's Act entry.
 *
 * Curryable: supply `value` to apply now, or omit it for a Mapper — decided
 * by arity, never by inspecting the value (see docs/adr/0003-currying.md).
 */
export function ifJust<A, R extends NotAPromise<R>, T extends A>(
  fn: (value: A) => R,
  value: T | undefined,
): Maybe<T>
export function ifJust<A, R extends NotAPromise<R>>(
  fn: (value: A) => R,
): <T extends A>(value: Maybe<T>) => Maybe<T>
export function ifJust<T, R extends NotAPromise<R>>(
  fn: (value: Just<T>) => R,
  ...value: [] | [Maybe<T>]
): CurryableMapper<Maybe<T>, Maybe<T>> {
  return curry(
    (value: Maybe<T>) => {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- see isJust in ./index.ts
      if (value !== undefined) {
        fn(value as Just<T>)
      }
      return value
    },
    ...value,
  )
}

/**
 * Acts only when the value is `Nothing` — `fn` takes no argument, since a
 * `Nothing` carries nothing to inspect (compare `fallback`'s
 * `fn: () => T`). See {@link act} for the family's contract, and
 * CONTEXT.md's Act entry.
 *
 * Curryable: supply `value` to apply now, or omit it for a Mapper — decided
 * by arity, never by inspecting the value (see docs/adr/0003-currying.md).
 */
export function ifNothing<T, R extends NotAPromise<R>>(
  fn: () => R,
  value: T | undefined,
): Maybe<T>
export function ifNothing<R extends NotAPromise<R>>(
  fn: () => R,
): <T>(value: Maybe<T>) => Maybe<T>
export function ifNothing<T, R extends NotAPromise<R>>(
  fn: () => R,
  ...value: [] | [Maybe<T>]
): CurryableMapper<Maybe<T>, Maybe<T>> {
  return curry(
    (value: Maybe<T>) => {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- see isJust in ./index.ts
      if (value === undefined) {
        fn()
      }
      return value
    },
    ...value,
  )
}
