/* PROTOTYPE #120 — the two owner questions from round 1 of PR 194's review.
   Typechecks as written (`tsc -p prototypes/120`): a `@ts-expect-error`
   marks a line the compiler refuses on the branch. */
/* eslint-disable */
import { attempt, collect } from '../../src/result/index.js'
import type { Result } from '../../src/result/index.js'
import type { Branded } from '../../src/brand/index.js'

class InvalidId extends Error {
  readonly kind = 'InvalidId' as const
}
type Id = Branded<string, 'Id'>
declare function id(raw: string): Result<Id, InvalidId>
declare const rows: { key: string; id: string }[]

// ── Question 1 (finding 3): bodies that are plain values, refused ──────────
// All four compile on main. An Error fits each type, so success's test, which
// attempt now has, refuses them.

// A dictionary.
export const dictionary = (): Result<Record<string, Id>, InvalidId> =>
  // @ts-expect-error - refused: an index-signature type
  attempt((take) => {
    const out: Record<string, Id> = {}
    for (const row of rows) out[row.key] = take(id(row.id))
    return out
  })

// The same through Object.fromEntries.
export const fromEntries = attempt((take) =>
  // @ts-expect-error - refused: Object.fromEntries gives { [k: string]: Id }
  Object.fromEntries(rows.map((row) => [row.key, take(id(row.id))])),
)

// An object whose members are all optional.
export const optional = attempt((take): { nick?: Id } =>
  // @ts-expect-error - refused: an all-optional type
  ({ nick: take(id('a')) }),
)

// The ways out that compile under the refusal.
export const asMap = attempt(
  (take) => new Map(rows.map((row) => [row.key, take(id(row.id))] as const)),
)
export const wrapped = attempt((take) => {
  const byKey: Record<string, Id> = {}
  for (const row of rows) byKey[row.key] = take(id(row.id))
  return { byKey }
})

// ── Question 2 (finding 6): an enclosing attempt's leave ───────────────────
// Both compile (a type that hides the Promise). The late `take` belongs to
// the outer attempt, and its rejection is unhandled: Node exits 1.
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

export const viaBuild = () =>
  attempt<void, InvalidId>((take) => {
    const log: (parts: { readonly n: Id }) => void = async ({ n }) => {
      await later()
      take(id(n))
    }
    return take(collect({ n: id('a') }, log))
  })

export const viaInner = () =>
  attempt<void, InvalidId>((outer) => {
    const body: () => void = async () => {
      await later()
      outer(id('BAD'))
    }
    return outer(attempt<void, InvalidId>(body))
  })
