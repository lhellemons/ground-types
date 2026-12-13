/* PROTOTYPE #118 — throwaway. An invented booking domain the candidates are
   shown on: two leaf value objects whose errors are Domain Errors. */
import { failure, success } from '../../src/result/index.js'
import type { Result } from '../../src/result/index.js'
import type { Branded } from '../../src/brand/index.js'
import { DomainError } from '../../src/domain/index.js'

export class InvalidEmail extends DomainError<
  'invalid-email',
  { readonly value: string }
> {
  constructor(value: string) {
    super('invalid-email', { value }, `"${value}" is not an email address`)
  }
}
export class InvalidDay extends DomainError<
  'invalid-day',
  { readonly value: number }
> {
  constructor(value: number) {
    super('invalid-day', { value }, `${value} is not a day`)
  }
}
export class EndsBeforeStart extends DomainError<'ends-before-start', null> {
  constructor() {
    super('ends-before-start', null, 'a stay ends after it starts')
  }
}

export type Email = Branded<string, 'Email'>
export const Email = {
  from: (value: string): Result<Email, InvalidEmail> =>
    value.includes('@')
      ? success(value as Email)
      : failure(new InvalidEmail(value)),
}
export type Day = Branded<number, 'Day'>
export const Day = {
  from: (value: number): Result<Day, InvalidDay> =>
    Number.isInteger(value) && value >= 1 && value <= 31
      ? success(value as Day)
      : failure(new InvalidDay(value)),
}

export type BookingDTO = {
  readonly email: string
  readonly stay: { readonly from: number; readonly to: number }
  readonly guests: readonly string[]
}
export class Stay {
  constructor(
    readonly from: Day,
    readonly to: Day,
  ) {}
}
export class Booking {
  constructor(
    readonly email: Email,
    readonly stay: Stay,
    readonly guests: readonly Email[],
  ) {}
}

/** Four mistakes: the email, both days, and the second guest. */
export const bad: BookingDTO = {
  email: 'ann',
  stay: { from: 0, to: 99 },
  guests: ['bob@x.nl', 'cas'],
}
export const good: BookingDTO = {
  email: 'ann@x.nl',
  stay: { from: 3, to: 5 },
  guests: ['bob@x.nl', 'cas@x.nl'],
}
