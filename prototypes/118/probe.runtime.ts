/* PROTOTYPE #118 — what the candidates do at run time. */
import { describe, expect, it } from 'vitest'
import { isFailure } from '../../src/result/index.js'
import { collectAll, collectValid, Failures } from './accumulate.js'
import {
  all,
  byHand,
  halfConverted,
  InvalidBooking,
  nested,
  read,
  today,
  validGuests,
  validGuests2,
  validParts,
} from './example.js'
import { bad, Booking, Day, good, InvalidDay, InvalidEmail } from './domain.js'

describe('example.ts', () => {
  it('collect reports one of the four mistakes', () => {
    expect(today(bad)).toBeInstanceOf(InvalidEmail)
    expect(today(good)).toBeInstanceOf(Booking)
  })
  it('collectAll reports all four, in part order, with their paths', () => {
    expect(all(good)).toBeInstanceOf(Booking)
    expect(all(bad)).toBeInstanceOf(AggregateError)
    expect(read(bad)?.parts).toEqual([
      { path: ['email'], code: 'invalid-email', params: { value: 'ann' } },
      { path: ['stay', 'from'], code: 'invalid-day', params: { value: 0 } },
      { path: ['stay', 'to'], code: 'invalid-day', params: { value: 99 } },
      { path: ['guests', 1], code: 'invalid-email', params: { value: 'cas' } },
    ])
    expect((all(bad) as Error).message).toBe(
      'email: "ann" is not an email address; stay.from: 0 is not a day; ' +
        'stay.to: 99 is not a day; guests.1: "cas" is not an email address',
    )
  })
  it('nested keeps the tree, three entries', () => {
    const tree = nested(bad)
    if (!isFailure(tree)) throw new Error('expected a Failure')
    expect(tree.errors.map((e) => e.name)).toEqual([
      'InvalidEmail',
      'Failures',
      'Failures',
    ])
  })
  it('a factory that still uses collect hides a mistake', () => {
    const r = halfConverted(bad)
    if (!isFailure(r)) throw new Error('expected a Failure')
    expect(r.parts.map(({ path }) => path.join('.'))).toEqual([
      'email',
      'stay',
      'guests.1',
    ])
  })
  it('by hand works with what ships', () => {
    const r = byHand(bad)
    expect(r).toBeInstanceOf(InvalidBooking)
    expect((r as InvalidBooking).errors).toHaveLength(3)
  })
  it('keeping the valid parts of a list: one-liner and combinator agree', () => {
    expect(validGuests(bad).value).toEqual(['bob@x.nl'])
    expect(validGuests(bad).diagnostics[0]).toBeInstanceOf(InvalidEmail)
    expect(validGuests2(bad)).toEqual(validGuests(bad))
    expect(validParts(bad).value).toEqual({ note: 'late arrival' })
  })
})

describe('edges', () => {
  it('the path names the keys of the parts, not those of the DTO', () => {
    const dto = { 'first-day': 0 }
    const r = collectAll({ firstDay: Day.from(dto['first-day']) })
    expect((r as Failures).parts[0].path).toEqual(['firstDay'])
  })
  it('on success collectAll returns its argument, as collect does', () => {
    const parts = { d: Day.from(1) }
    expect(collectAll(parts)).toBe(parts)
  })
  it('flattening leaves the inner Failures as it was', () => {
    const inner = collectAll({ d: Day.from(0) })
    const outer = collectAll({ a: inner })
    expect((inner as Failures).parts[0].path).toEqual(['d'])
    expect((outer as Failures).parts[0].path).toEqual(['a', 'd'])
    expect((outer as Failures).errors[0]).toBeInstanceOf(InvalidDay)
  })
  it('an AggregateError that is no Failures stays one entry', () => {
    const other = new AggregateError([new Error('x'), new Error('y')])
    const r = collectAll({ a: other as AggregateError | number })
    expect((r as Failures).errors).toEqual([other])
  })
  it('keeping the valid elements closes the gaps in a list', () => {
    expect(
      collectValid([Day.from(0), Day.from(2), Day.from(0), Day.from(4)]).value,
    ).toEqual([2, 4])
  })
})
