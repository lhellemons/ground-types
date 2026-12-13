/* PROTOTYPE #118 — throwaway, not part of the library. The accumulating
   fan-ins, written against the shipped `collect` and `/best-effort`:
     A  collectAll, nested      an inner `Failures` stays one entry
     B  collectAll, flat        an inner `Failures` is spread
     C  collectAll, flat + path as B, each error with the path of its part
     K  collectValid            keeps the parts that passed
   Nothing in src/ imports this. */
import { bestEffort } from '../../src/best-effort/index.js'
import type { BestEffort } from '../../src/best-effort/index.js'
import { isFailure } from '../../src/result/index.js'
import type {
  Collected,
  CollectGuard,
  Failed,
  NotAGenerator,
  NotAPromise,
  Parts,
  PartsGuard,
  Result,
} from '../../src/result/index.js'
import type { ErrorOf, ValueOf } from '../../src/result/internal.js'

type Key = string | number

/* The members of the parts: a list as `forEach` visits it, an index inherited
   from its prototype included (`collect` reads own indices only), an object by
   its own string keys. */
function members(parts: object): [Key, unknown][] {
  if (Array.isArray(parts)) {
    const found: [Key, unknown][] = []
    parts.forEach((part: unknown, index) => found.push([index, part]))
    return found
  }
  return Object.getOwnPropertyNames(parts).map((key) => [
    key,
    (parts as Record<string, unknown>)[key],
  ])
}

/* ---- A. nested ------------------------------------------------------------ */

/** Every failed part, in part order. An `Error`, so it is an ordinary
 * Failure. */
export class NestedFailures<E extends Error = Error> extends AggregateError {
  declare readonly errors: E[]
  constructor(errors: readonly E[]) {
    super(errors, `${errors.length} of the parts failed`)
    this.name = 'Failures'
  }
}

export function collectAllNested<P extends Parts & CollectGuard<P>>(
  parts: P,
): Result<Collected<P>, NestedFailures<Failed<P>>> {
  const errors = members(parts)
    .map(([, part]) => part)
    .filter((part) => isFailure(part as Result<unknown>))
  return (errors.length > 0
    ? new NestedFailures(errors as Error[])
    : parts) as unknown as Result<Collected<P>, NestedFailures<Failed<P>>>
}

/* ---- B and C. flat, with the path of each part ----------------------------- */

/** One failed part: its error, and where it sat in the parts. */
export type FailedPart<E extends Error = Error> = {
  readonly path: readonly Key[]
  readonly error: E
}

/** Every failed part, in part order. B is this class without `parts`. */
export class Failures<E extends Error = Error> extends AggregateError {
  declare readonly errors: E[]
  /* A private member makes the class nominal: another AggregateError
     subclass does not count as a `Failures` in the types either. */
  readonly #parts: readonly FailedPart<E>[]
  constructor(parts: readonly FailedPart<E>[]) {
    super(
      parts.map((part) => part.error),
      parts
        .map(({ path, error }) => `${path.join('.')}: ${error.message}`)
        .join('; '),
    )
    this.name = 'Failures'
    this.#parts = parts
  }
  get parts(): readonly FailedPart<E>[] {
    return this.#parts
  }
}

/** The errors of `E`, an inner `Failures` read as what it holds. */
export type Flat<E extends Error> = E extends Failures<infer I> ? I : E

/** `never` when no part can fail. */
export type FailuresOf<P> = [Failed<P>] extends [never]
  ? never
  : Failures<Flat<Failed<P>>>

export function collectAll<P extends Parts & CollectGuard<P>>(
  parts: P,
): Result<Collected<P>, FailuresOf<P>>
export function collectAll<
  P extends Parts & PartsGuard<P>,
  R extends NotAPromise<R> & NotAGenerator<R>,
>(
  parts: P,
  build: (parts: Collected<P>) => R,
): Result<ValueOf<R>, FailuresOf<P> | ErrorOf<R>>
export function collectAll(
  parts: object,
  build?: (parts: never) => unknown,
): unknown {
  const failed = members(parts).flatMap(([key, part]): FailedPart[] => {
    if (!isFailure(part as Result<unknown>)) return []
    return part instanceof Failures
      ? (part as Failures).parts.map(({ path, error }) => ({
          path: [key, ...path],
          error,
        }))
      : [{ path: [key], error: part as Error }]
  })
  if (failed.length > 0) return new Failures(failed)
  return build === undefined ? parts : build(parts as never)
}

/* ---- K. keep the parts that passed ----------------------------------------- */

/** The parts that passed: a list without the failed elements, an object of
 * parts with every member optional, one that cannot fail included. */
export type Valid<P> = P extends readonly unknown[]
  ? readonly ValueOf<P[number]>[]
  : { readonly [K in keyof P]?: ValueOf<P[K]> }

export function collectValid<P extends Parts & PartsGuard<P>>(
  parts: P,
): BestEffort<Valid<P>, Failed<P>> {
  const passed: [Key, unknown][] = []
  const errors: Error[] = []
  for (const [key, part] of members(parts)) {
    if (isFailure(part as Result<unknown>)) errors.push(part as Error)
    else passed.push([key, part])
  }
  return bestEffort(
    Array.isArray(parts)
      ? passed.map(([, part]) => part)
      : Object.fromEntries(passed),
    errors,
  ) as BestEffort<Valid<P>, Failed<P>>
}
