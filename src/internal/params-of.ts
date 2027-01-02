/* Module-private, shared by `/fn/box` and `/call`, which import it as types
   only. Absent from the package's exports map: it ships in `dist` so
   declaration emit can reference it, but a consumer cannot import it. */

import type { IsAny } from '../result/internal.js'

/**
 * The parameter list every member of `F` accepts: `Parameters<F>` for a
 * single function. For a union of functions it is the intersection of their
 * lists, so an argument only some members take is refused, and it is `never`
 * when the lists differ in declared length, an optional parameter counted.
 * For an overloaded function it is the last overload's list.
 */
export type ParamsOf<F> =
  SameLength<F> extends true
    ? [F] extends [(...args: infer P extends unknown[]) => unknown]
      ? P
      : never
    : never

/** The parameter list of each member of `F`, as the members of a union. */
type Lists<F> = F extends (...args: infer P extends unknown[]) => unknown
  ? P
  : never

/* Each member's length, held in a tuple so that the `1 | 2` of an optional
   parameter stays one member; they are the same when their union fits their
   intersection. */
type Lengths<F> = F extends unknown ? [Lists<F>['length']] : never
type SameLength<F> = [Lengths<F>] extends [Intersect<Lengths<F>>] ? true : false

type Intersect<U> = (U extends unknown ? (u: U) => void : never) extends (
  i: infer I,
) => void
  ? I
  : never

/**
 * The argument lists of a call of `F` with one argument at most: `[]` when
 * every member can be called with none, and `[input: I]` when every member
 * can be called with one. It is `never` when `F` has no such call, as for a
 * union {@link ParamsOf} finds no list for.
 */
export type InputArgs<F> = [ParamsOf<F>] extends [never]
  ? never
  : ([] extends ParamsOf<F> ? [] : never) | OneInput<F>

/**
 * `[input: I]`, `I` being what every member of `F` takes as its only
 * argument, or `never` when a member cannot be called with exactly one.
 */
export type OneInput<F> = [ParamsOf<F>] extends [never]
  ? never
  : Intersect<
        F extends unknown ? { readonly only: OnlyArgument<Lists<F>> } : never
      > extends { readonly only: infer Only }
    ? [Only] extends [{ readonly input: infer I }]
      ? [Only] extends [never]
        ? never
        : [input: I]
      : never
    : never

/* The only argument of a one-argument call with the list `P`, or `never`
   when there is no such call. An `any` is read as `unknown`, which another
   member's type narrows, where `any` would swallow it. Each member of a union
   of lists is read on its own. */
type OnlyArgument<P extends unknown[]> = P extends []
  ? never
  : P extends [...infer Before, infer Last]
    ? [] extends Before
      ? Input<Last>
      : never
    : P extends [unknown, ...infer After]
      ? [] extends After
        ? Input<P[0]>
        : never
      : Input<P[0]>

type Input<A> = { readonly input: IsAny<A> extends true ? unknown : A }
