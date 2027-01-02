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
 * Admits a value typed `undefined` alone — a known `Nothing`, or `never` —
 * as `unknown`, and every other type, `any` included, as `never`. The
 * known-absent overloads below take `V & KnownAbsent<V>`.
 */
type KnownAbsent<V> = 0 extends 1 & V
  ? never
  : [V] extends [undefined]
    ? unknown
    : never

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
 * Unlike `map`'s, the unapplied form stays generic: it takes any value
 * `fn` takes and hands it back with its own type, so one `act(log)` slots
 * into chains over any `Maybe`.
 *
 * All three take a value typed `undefined` alone, a known `Nothing`
 * (`nothing<number>()`, or a `Maybe` variable narrowed to it by
 * assignment), in both forms. The applied form returns it typed
 * `undefined`, and `act`'s `fn` must then accept `undefined`.
 */
export function act<R extends NotAPromise<R>, V>(
  fn: (value: undefined) => R,
  value: V & KnownAbsent<V>,
): V & undefined
export function act<R extends NotAPromise<R>, T>(
  fn: (value: NoInfer<T> | undefined) => R,
  value: T | undefined,
): Maybe<T>
export function act<
  R extends NotAPromise<R>,
  T extends NonNullable<unknown> | null,
>(fn: (value: Maybe<T>) => R, value: T | undefined): Maybe<T>
export function act<R extends NotAPromise<R>, T>(
  fn: (value: Maybe<T>) => R,
  value: Maybe<T>,
): Maybe<T>
export function act<A, R extends NotAPromise<R>>(
  fn: (value: A) => R,
): <V extends A>(value: V) => V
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
 * `Nothing` passes through untouched and `fn` never runs, so on a known
 * `Nothing` `fn` may take any parameter type; its return must still not
 * be a thenable. See {@link act} for the family's contract, and
 * CONTEXT.md's Act entry.
 *
 * Curryable: supply `value` to apply now, or omit it for a Mapper — decided
 * by arity, never by inspecting the value (see docs/adr/0003-currying.md).
 */
export function ifJust<A, R extends NotAPromise<R>, V>(
  fn: (value: A) => R,
  value: V & KnownAbsent<V>,
): V & undefined
export function ifJust<A, R extends NotAPromise<R>, T extends A>(
  fn: (value: A) => R,
  value: T | undefined,
): Maybe<T>
export function ifJust<A, R extends NotAPromise<R>>(
  fn: (value: A) => R,
): <V extends A | undefined>(value: V) => V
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
export function ifNothing<V, R extends NotAPromise<R>>(
  fn: () => R,
  value: V & KnownAbsent<V>,
): V & undefined
export function ifNothing<T, R extends NotAPromise<R>>(
  fn: () => R,
  value: T | undefined,
): Maybe<T>
export function ifNothing<R extends NotAPromise<R>>(
  fn: () => R,
): <V>(value: V) => V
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
