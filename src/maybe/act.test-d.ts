import { describe, expectTypeOf, it } from 'vitest'
import { act, ifJust, ifNothing } from './act.js'
import { map, maybe, nothing } from './index.js'
import { pipe } from '../fn/index.js'
import type { Maybe } from './index.js'

/**
 * Pins the act family's signatures on `/maybe` (#50): callbacks generic
 * over `R extends NotAPromise<R>` with returns discarded, thenables a
 * worded compile error, returns widened to `Maybe<T>`, and — unlike
 * `map`/`andThen` — deferred-generic unapplied forms that hand back the
 * type they are applied to, so a wide callback (every logger) does not
 * collapse a pipe chain.
 */

interface User {
  name: string
}
declare const find: (id: string) => User | undefined
declare const log: (x: unknown) => void

describe('act', () => {
  it('applied: receives the whole Maybe, hands it back widened', () => {
    expectTypeOf(act(log, find('u'))).toEqualTypeOf<Maybe<User>>()
  })

  it('applied: a sync return is accepted and discarded', () => {
    expectTypeOf(act((v) => JSON.stringify(v), find('u'))).toEqualTypeOf<
      Maybe<User>
    >()
  })

  it('deferred: stays generic, so a wide logger does not collapse the chain', () => {
    expectTypeOf(
      pipe(
        find('u'),
        act(log),
        map((u) => u.name),
      ),
    ).toEqualTypeOf<Maybe<string>>()
  })

  it('applied form spells its value T | undefined, per ADR 0003', () => {
    expectTypeOf(act(log, undefined as string | undefined)).toEqualTypeOf<
      Maybe<string>
    >()
  })
})

describe('ifJust', () => {
  it('applied: receives the Just, hands the whole Maybe back', () => {
    expectTypeOf(ifJust((u: User) => log(u.name), find('u'))).toEqualTypeOf<
      Maybe<User>
    >()
  })

  it('deferred: binds at application', () => {
    expectTypeOf(
      pipe(
        find('u'),
        ifJust((u: User) => u.name.length),
      ),
    ).toEqualTypeOf<Maybe<User>>()
  })

  it('rejects a callback for a value the chain cannot carry', () => {
    // @ts-expect-error — the callback's parameter must fit the Just
    ifJust((s: string) => s.length, find('u'))
  })
})

describe('ifNothing', () => {
  it('applied: the callback takes no argument — a Nothing carries nothing', () => {
    expectTypeOf(ifNothing(() => log('none'), find('u'))).toEqualTypeOf<
      Maybe<User>
    >()
  })

  it('deferred: binds at application, sync return discarded', () => {
    expectTypeOf(
      pipe(
        find('u'),
        ifNothing(() => 0),
      ),
    ).toEqualTypeOf<Maybe<User>>()
  })
})

describe('a known Nothing: an expression typed undefined alone (#232)', () => {
  const absent = nothing<User>()

  it('passes both forms of all three, handed back typed undefined', () => {
    expectTypeOf(act(log)(absent)).toEqualTypeOf<undefined>()
    expectTypeOf(act(log, absent)).toEqualTypeOf<undefined>()
    expectTypeOf(ifJust(log)(absent)).toEqualTypeOf<undefined>()
    expectTypeOf(ifJust(log, absent)).toEqualTypeOf<undefined>()
    expectTypeOf(ifNothing(() => 0)(absent)).toEqualTypeOf<undefined>()
    expectTypeOf(ifNothing(() => 0, absent)).toEqualTypeOf<undefined>()
  })

  it('includes a variable annotated Maybe but narrowed by its assignment', () => {
    const missing: Maybe<User> = undefined
    expectTypeOf(act(log)(missing)).toEqualTypeOf<undefined>()
    expectTypeOf(act(log, missing)).toEqualTypeOf<undefined>()
  })

  it("act's callback receives it, so it must accept undefined, in both forms", () => {
    // @ts-expect-error — fn receives the Nothing, undefined
    act((n: number) => n.toFixed(), nothing<number>())
    // @ts-expect-error — the same for a bare undefined
    act((n: number) => n.toFixed(), undefined)
    // @ts-expect-error — and for the deferred form
    act((n: number) => n.toFixed())(nothing<number>())
    expectTypeOf(
      act((n: number | undefined) => n?.toFixed(), nothing<number>()),
    ).toEqualTypeOf<undefined>()
  })

  it("ifJust's callback never runs on it, so any callback is accepted", () => {
    const greet = (u: User) => u.name
    expectTypeOf(ifJust(greet, absent)).toEqualTypeOf<undefined>()
    expectTypeOf(ifJust(greet)(absent)).toEqualTypeOf<undefined>()
  })

  it('takes it as map(f) does', () => {
    expectTypeOf(map((u: User) => u.name)(absent)).toEqualTypeOf<
      Maybe<string>
    >()
  })
})

describe('a wide value (#232)', () => {
  const wide = null as unknown

  it('passes both forms, handed back wide', () => {
    expectTypeOf(act(log, wide)).toEqualTypeOf<unknown>()
    expectTypeOf(act(log)(wide)).toEqualTypeOf<unknown>()
    expectTypeOf(ifJust(log, wide)).toEqualTypeOf<unknown>()
    expectTypeOf(ifJust(log)(wide)).toEqualTypeOf<unknown>()
    expectTypeOf(ifNothing(() => 0, wide)).toEqualTypeOf<unknown>()
    expectTypeOf(ifNothing(() => 0)(wide)).toEqualTypeOf<unknown>()
  })

  it('refuses a callback narrower than the value, in both forms', () => {
    // @ts-expect-error — act's fn receives the whole wide value
    act((u: User | undefined) => u, wide)
    // @ts-expect-error — the same for the deferred form
    act((u: User | undefined) => u)(wide)
    // @ts-expect-error — ifJust's fn receives a Just that may be anything
    ifJust((u: User) => u.name, wide)
    // @ts-expect-error — the same for the deferred form
    ifJust((u: User) => u.name)(wide)
  })
})

describe('a known-present value (#232)', () => {
  const user: User = { name: 'Ada' }
  const greet = (u: User) => u.name

  it('the applied forms widen it to a Maybe; the deferred forms hand it back as is', () => {
    expectTypeOf(act(log, user)).toEqualTypeOf<Maybe<User>>()
    expectTypeOf(act(log)(user)).toEqualTypeOf<User>()
    expectTypeOf(ifJust(greet, user)).toEqualTypeOf<Maybe<User>>()
    expectTypeOf(ifJust(greet)(user)).toEqualTypeOf<User>()
    expectTypeOf(ifNothing(() => 0, user)).toEqualTypeOf<Maybe<User>>()
    expectTypeOf(ifNothing(() => 0)(user)).toEqualTypeOf<User>()
  })
})

describe('an absent value typed as a Maybe', () => {
  it('passes both forms of all three, T inferred', () => {
    const typed = () => maybe<User>(undefined)
    expectTypeOf(act(log)(typed())).toEqualTypeOf<Maybe<User>>()
    expectTypeOf(act(log, typed())).toEqualTypeOf<Maybe<User>>()
    expectTypeOf(ifJust(log)(typed())).toEqualTypeOf<Maybe<User>>()
    expectTypeOf(ifJust(log, typed())).toEqualTypeOf<Maybe<User>>()
    expectTypeOf(ifNothing(() => 0)(typed())).toEqualTypeOf<Maybe<User>>()
    expectTypeOf(ifNothing(() => 0, typed())).toEqualTypeOf<Maybe<User>>()
  })
})

describe('the synchronous-only rule', () => {
  it('rejects async callbacks in the applied forms', () => {
    // @ts-expect-error — an unawaited side effect reads as awaited; keep it synchronous
    act(async () => undefined, find('u'))
    // @ts-expect-error — same rule for the conditional form
    ifJust(async (u: User) => u, find('u'))
    // @ts-expect-error — and for the absent case
    ifNothing(async () => undefined, find('u'))
  })

  it('rejects async callbacks in the deferred forms too', () => {
    // @ts-expect-error — the constraint holds on both paths
    act(async () => undefined)
    // @ts-expect-error — the constraint holds on both paths
    ifNothing(async () => undefined)
  })

  it('deliberate fire-and-forget stays expressible', () => {
    expectTypeOf(
      act((v) => {
        void Promise.resolve(v)
      }, find('u')),
    ).toEqualTypeOf<Maybe<User>>()
  })
})
