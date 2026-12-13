/* PROTOTYPE #118 — what TypeScript infers for the candidates. */
import { describe, expectTypeOf, it } from 'vitest'
import type { BestEffort } from '../../src/best-effort/index.js'
import type { ErrorOf, ValueOf } from '../../src/result/internal.js'
import { success } from '../../src/result/index.js'
import { collectAll } from './accumulate.js'
import type { Failures, NestedFailures } from './accumulate.js'
import type {
  all,
  byHand,
  halfConverted,
  InvalidBooking,
  nested,
  today,
  validGuests,
  validGuests2,
  validParts,
} from './example.js'
import { Day, Email } from './domain.js'
import type {
  Booking,
  EndsBeforeStart,
  InvalidDay,
  InvalidEmail,
} from './domain.js'

type R<F extends (...args: never[]) => unknown> = ReturnType<F>

describe('types', () => {
  it('collectAll flat: one Failures over the leaf errors', () => {
    expectTypeOf<ValueOf<R<typeof all>>>().toEqualTypeOf<Booking>()
    expectTypeOf<ErrorOf<R<typeof all>>>().toEqualTypeOf<
      Failures<InvalidEmail | InvalidDay | EndsBeforeStart>
    >()
  })
  it('collectAll nested: the inner Failures stays in the union', () => {
    expectTypeOf<ErrorOf<R<typeof nested>>>().toEqualTypeOf<
      NestedFailures<
        InvalidEmail | NestedFailures<InvalidDay> | NestedFailures<InvalidEmail>
      >
    >()
  })
  it('collect: the leaf union, no wrapper', () => {
    expectTypeOf<ErrorOf<R<typeof today>>>().toEqualTypeOf<
      InvalidEmail | InvalidDay | EndsBeforeStart
    >()
  })
  it('by hand: the parts errors stay beside the aggregate', () => {
    expectTypeOf<ErrorOf<R<typeof byHand>>>().toEqualTypeOf<
      InvalidBooking | InvalidEmail | InvalidDay
    >()
  })
  it('half converted: the type does not show that errors go missing', () => {
    expectTypeOf<ErrorOf<R<typeof halfConverted>>>().toEqualTypeOf<
      ErrorOf<R<typeof all>>
    >()
  })
  it('no part can fail: no Failures', () => {
    const r = collectAll({ a: 1 })
    expectTypeOf<ErrorOf<typeof r>>().toEqualTypeOf<never>()
  })
  it('a flat mix of a direct error and a list', () => {
    const r = collectAll([Day.from(1), collectAll([Email.from('a')])] as const)
    expectTypeOf<ErrorOf<typeof r>>().toEqualTypeOf<
      Failures<InvalidDay | InvalidEmail>
    >()
  })
  it('an AggregateError that is no Failures is not flattened', () => {
    class Other extends AggregateError {
      readonly kind = 'other' as const
    }
    const r = collectAll({ a: success(1) as number | Other })
    expectTypeOf<ErrorOf<typeof r>>().toEqualTypeOf<Failures<Other>>()
  })
  it('keeping the valid elements of a list: one-liner and combinator', () => {
    expectTypeOf<R<typeof validGuests>>().toExtend<
      BestEffort<readonly Email[], InvalidEmail>
    >()
    expectTypeOf<R<typeof validGuests2>>().toEqualTypeOf<
      BestEffort<readonly Email[], InvalidEmail>
    >()
  })
  it('keeping the valid members of an object: all optional', () => {
    expectTypeOf<R<typeof validParts>>().toEqualTypeOf<
      BestEffort<
        {
          readonly email?: Email
          readonly from?: Day
          readonly note?: string
        },
        InvalidEmail | InvalidDay
      >
    >()
  })
})
