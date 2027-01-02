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
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- pins how an any behaves
declare const loose: any
type MaybeUser = Maybe<User>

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

describe('a never (#232)', () => {
  it('the applied forms hand it back as never', () => {
    const fail = (): never => {
      throw new Error()
    }
    expectTypeOf(act(() => 0, fail())).toEqualTypeOf<never>()
    expectTypeOf(ifJust(() => 0, fail())).toEqualTypeOf<never>()
    expectTypeOf(ifNothing(() => 0, fail())).toEqualTypeOf<never>()
  })
})

describe('the escape hatch it replaces (#232)', () => {
  it('naming T where the Mapper is applied no longer compiles: V is the whole type', () => {
    const absent = nothing<User>()
    // @ts-expect-error — <User> names the argument's type, and undefined is not a User
    act(log)<User>(absent)
    expectTypeOf(act(log)<MaybeUser>(absent)).toEqualTypeOf<MaybeUser>()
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

describe('an ordinary Maybe and a narrow callback (#232)', () => {
  it("act's callback receives the Nothing too, so it must accept undefined", () => {
    // @ts-expect-error — the Maybe may be Nothing
    act((u: User) => u.name, find('u'))
    // @ts-expect-error — the same for the deferred form
    act((u: User) => u.name)(find('u'))
    expectTypeOf(
      act((u: User | undefined) => u?.name, find('u')),
    ).toEqualTypeOf<Maybe<User>>()
  })
})

describe('an any (#232)', () => {
  it('passes both forms of all three, handed back any', () => {
    expectTypeOf(act(log, loose)).toBeAny()
    expectTypeOf(act(log)(loose)).toBeAny()
    expectTypeOf(ifJust(log, loose)).toBeAny()
    expectTypeOf(ifJust(log)(loose)).toBeAny()
    expectTypeOf(ifNothing(() => 0, loose)).toBeAny()
    expectTypeOf(ifNothing(() => 0)(loose)).toBeAny()
  })

  it('a callback that takes the Nothing does not turn it into one', () => {
    const seen = (u: User | undefined) => u?.name
    const greet = (u: User) => u.name
    expectTypeOf(act(seen, loose)).toBeAny()
    expectTypeOf(act((u: User | undefined) => u, loose)).toBeAny()
    expectTypeOf(ifJust(greet, loose)).toBeAny()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- pins an any callback
    expectTypeOf(ifNothing(loose as () => any, loose)).toBeAny()
  })
})

describe('generic callers (#232)', () => {
  it('the applied forms return Maybe<T> for an unresolved T', () => {
    function acted<T>(x: T | undefined): Maybe<T> {
      return act(log, x)
    }
    function whole<X>(m: Maybe<X>): Maybe<X> {
      return act((_: Maybe<X>) => 0, m)
    }
    function justs<T>(x: T | undefined): Maybe<T> {
      return ifJust(log, x)
    }
    function nothings<T>(x: T | undefined): Maybe<T> {
      return ifNothing(() => 0, x)
    }
    expectTypeOf(acted<User>).returns.toEqualTypeOf<Maybe<User>>()
    expectTypeOf(whole<User>).returns.toEqualTypeOf<Maybe<User>>()
    expectTypeOf(justs<User>).returns.toEqualTypeOf<Maybe<User>>()
    expectTypeOf(nothings<User>).returns.toEqualTypeOf<Maybe<User>>()
  })

  it('the deferred forms hand back the Maybe<T> they are applied to', () => {
    function acted<T>(x: Maybe<T>): Maybe<T> {
      return act(log)(x)
    }
    function justs<T>(x: Maybe<T>): Maybe<T> {
      return ifJust(log)(x)
    }
    function nothings<T>(x: Maybe<T>): Maybe<T> {
      return ifNothing(() => 0)(x)
    }
    expectTypeOf(acted<User>).returns.toEqualTypeOf<Maybe<User>>()
    expectTypeOf(justs<User>).returns.toEqualTypeOf<Maybe<User>>()
    expectTypeOf(nothings<User>).returns.toEqualTypeOf<Maybe<User>>()
  })

  it('takes a callback over the Maybe of a constrained T', () => {
    function observe<T extends number>(
      x: T | undefined,
      fn: (x: Maybe<T>) => void,
    ): Maybe<T> {
      return act(fn, x)
    }
    expectTypeOf(observe<1>).returns.toEqualTypeOf<Maybe<1>>()
  })

  it('refuses a callback that does not take the Nothing, over an unresolved T', () => {
    function narrow<X>(m: Maybe<X>, f: (x: X) => void) {
      // @ts-expect-error — act's callback receives the Nothing too
      act(f, m)
    }
    expectTypeOf(narrow<User>).returns.toEqualTypeOf<void>()
  })
})

describe('explicit type arguments (#232)', () => {
  it('the applied ifNothing keeps its <T, R> order', () => {
    expectTypeOf(ifNothing<number, string>(() => '', 1)).toEqualTypeOf<
      Maybe<number>
    >()
  })

  it('an undefined type argument reaches the known-Nothing overloads', () => {
    const counted = (_: undefined) => 0
    expectTypeOf(
      act<number, undefined>(counted, undefined),
    ).toEqualTypeOf<undefined>()
    expectTypeOf(
      ifJust<undefined, number, undefined>(counted, undefined),
    ).toEqualTypeOf<undefined>()
    expectTypeOf(
      ifNothing<undefined, number>(() => 0, undefined),
    ).toEqualTypeOf<undefined>()
  })
})

describe("the applied act's callback (#232)", () => {
  it('receives the value with its Nothing arm', () => {
    const user = null as unknown as User
    act((u) => {
      expectTypeOf(u).toEqualTypeOf<User | undefined>()
    }, user)
    act((u) => {
      expectTypeOf(u).toEqualTypeOf<User | undefined>()
    }, find('u'))
  })
})
