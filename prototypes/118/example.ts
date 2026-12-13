/* PROTOTYPE #118 — the code the owner's questions are about. Throwaway.
   Everything here compiles (`prototypes/118/run.sh`); a `@ts-expect-error`
   marks a line the compiler refuses. The output in the comments is what
   `probe.runtime.ts` pins. The input `bad` has four mistakes: the email, both
   days of the stay, and the second guest. */
import { bestEffort } from '../../src/best-effort/index.js'
import {
  collect,
  failure,
  isFailure,
  isSuccess,
} from '../../src/result/index.js'
import { collectAll, collectAllNested, collectValid } from './accumulate.js'
import { Booking, Day, Email, EndsBeforeStart, Stay } from './domain.js'
import type { BookingDTO, InvalidDay, InvalidEmail } from './domain.js'

const stay = ({ from, to }: { readonly from: Day; readonly to: Day }) =>
  from < to ? new Stay(from, to) : failure(new EndsBeforeStart())

/* ══ 0. Today: `collect` stops at the first mistake ═══════════════════════════ */

export const today = (dto: BookingDTO) =>
  collect(
    {
      email: Email.from(dto.email),
      stay: collect(
        { from: Day.from(dto.stay.from), to: Day.from(dto.stay.to) },
        stay,
      ),
      guests: collect(dto.guests.map(Email.from)),
    },
    ({ email, stay, guests }) => new Booking(email, stay, guests),
  )
// today(bad) → InvalidEmail('"ann" is not an email address')
//              the other three mistakes are not reported

/* ══ 1. `collectAll`: every mistake at once ═══════════════════════════════════ */

export const all = (dto: BookingDTO) =>
  collectAll(
    {
      email: Email.from(dto.email),
      stay: collectAll(
        { from: Day.from(dto.stay.from), to: Day.from(dto.stay.to) },
        stay,
      ),
      guests: collectAll(dto.guests.map(Email.from)),
    },
    ({ email, stay, guests }) => new Booking(email, stay, guests),
  )
// Result<Booking, Failures<InvalidEmail | InvalidDay | EndsBeforeStart>>
// all(bad) → a `Failures` (an AggregateError) with four errors

/* ══ 2. The same by hand, with what ships today ═══════════════════════════════ */

export class InvalidBooking extends Error {
  constructor(readonly errors: readonly (InvalidEmail | InvalidDay)[]) {
    super(`${errors.length} of the parts failed`)
  }
}
export const byHand = (dto: BookingDTO) => {
  const parts = {
    email: Email.from(dto.email),
    from: Day.from(dto.stay.from),
    to: Day.from(dto.stay.to),
  }
  // `.filter(isFailure)` does not compile here: over parts of different types
  // it infers the first part's type only. `.filter(isFailure<unknown>)` compiles
  // but does not narrow.
  const errors = Object.values(parts).flatMap((part) =>
    part instanceof Error ? [part] : [],
  )
  if (errors.length > 0) return failure(new InvalidBooking(errors))
  return collect(parts, ({ email, from, to }) => ({ email, from, to }))
}
// The cost: the return type still names InvalidEmail and InvalidDay beside
// InvalidBooking, though no part can fail there any more.

/* ══ 3. Nested or flat, and with or without a path ════════════════════════════ */

export const nested = (dto: BookingDTO) =>
  collectAllNested({
    email: Email.from(dto.email),
    stay: collectAllNested({
      from: Day.from(dto.stay.from),
      to: Day.from(dto.stay.to),
    }),
    guests: collectAllNested(dto.guests.map(Email.from)),
  })

export function read(dto: BookingDTO) {
  const tree = nested(dto)
  if (isFailure(tree)) {
    // nested: [InvalidEmail, Failures[InvalidDay, InvalidDay], Failures[InvalidEmail]]
    // @ts-expect-error - a nested Failures has no `dto`: the caller recurses
    tree.errors.map((error) => error.dto)
  }
  const flat = all(dto)
  if (isFailure(flat)) {
    // flat: [InvalidEmail, InvalidDay, InvalidDay, InvalidEmail]
    const errors = flat.errors.map((error) => error.dto)
    // flat with a path: the same four, each with the place it came from
    const parts = flat.parts.map(({ path, error }) => ({ path, ...error.dto }))
    // { path: ['email'],        code: 'invalid-email', params: { value: 'ann' } }
    // { path: ['stay', 'from'], code: 'invalid-day',   params: { value: 0 } }
    // { path: ['stay', 'to'],   code: 'invalid-day',   params: { value: 99 } }
    // { path: ['guests', 1],    code: 'invalid-email', params: { value: 'cas' } }
    return { errors, parts }
  }
  return undefined
}

/* ══ 4. Two costs of accumulating ═════════════════════════════════════════════ */

// It is only as complete as the factories inside it. `Stay` below still uses
// `collect`, so its second day goes missing without a word: three errors, not
// four. Every factory on the way down has to move to `collectAll`.
export const halfConverted = (dto: BookingDTO) =>
  collectAll({
    email: Email.from(dto.email),
    stay: collect(
      { from: Day.from(dto.stay.from), to: Day.from(dto.stay.to) },
      stay,
    ),
    guests: collectAll(dto.guests.map(Email.from)),
  })

// And a factory that moves changes its error type, which breaks its callers.
export function caller(dto: BookingDTO) {
  const before = today(dto)
  if (isFailure(before)) before.code // 'invalid-email' | 'invalid-day' | …
  const after = all(dto)
  // @ts-expect-error - a Failures has `errors`, no `code` of its own
  if (isFailure(after)) after.code
}

/* ══ 5. Keep the parts that passed ════════════════════════════════════════════ */

// A list, with what ships today:
export const validGuests = (dto: BookingDTO) => {
  const guests = dto.guests.map(Email.from)
  return bestEffort(guests.filter(isSuccess), guests.filter(isFailure))
}
// validGuests(bad) → { value: ['bob@x.nl'], diagnostics: [InvalidEmail('cas')] }

// The same through a combinator:
export const validGuests2 = (dto: BookingDTO) =>
  collectValid(dto.guests.map(Email.from))

// An object of parts, which has no one-liner today. As `Valid` is written here,
// every member turns optional, the ones that cannot fail (`note`) included. A
// mapped type can keep those required: `ValidSplit` in `probe.test-d.ts`.
export const validParts = (dto: BookingDTO) =>
  collectValid({
    email: Email.from(dto.email),
    from: Day.from(dto.stay.from),
    note: 'late arrival',
  })
// BestEffort<{ readonly email?: Email; readonly from?: Day; readonly note?: string },
//            InvalidEmail | InvalidDay>
