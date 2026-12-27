import { describe, expectTypeOf, it } from 'vitest'
import { Maybe } from './box.js'
import * as free from './index.js'
import type { Just, Maybe as MaybeIndex, Nothing } from './index.js'
import type { Result } from '../result/index.js'

/**
 * Pins the Maybe Box surface declared in `./box.ts` — the held type every
 * member tracks, the narrowing, the negative cases the gates exist for, and
 * the merged name's two meanings (see docs/adr/0005-box-classes.md). The
 * assertions come from the typechecked prototypes on
 * `prototype/maybe-box-surface` (#43) and the tickets amending it.
 */

interface User {
  name: string
}
declare const find: (id: string) => User | undefined
declare const user: User
declare const log: (x: unknown) => void
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- pins how a held any behaves
declare const loose: any

/** `unknown` with its arms spelled out, as the Box holds it (#232). */
type SplitUnknown = NonNullable<unknown> | null | undefined

describe('ways in and the held type', () => {
  it('from boxes a possibly-absent value, tracking both arms', () => {
    expectTypeOf(Maybe.from(find('u')).value).toEqualTypeOf<MaybeIndex<User>>()
  })

  it('just enters as a Just and map keeps it one — the Box tracks the Nothing arm', () => {
    expectTypeOf(Maybe.just(user).map((u) => u.name).value).toEqualTypeOf<
      Just<string>
    >()
  })

  it('without assertJust the Nothing arm survives a map', () => {
    expectTypeOf(Maybe.from(find('u')).map((u) => u.name).value).toEqualTypeOf<
      MaybeIndex<string>
    >()
  })

  it('nothing<T>() holds Maybe<T>, so recovery stays callable', () => {
    expectTypeOf(
      Maybe.nothing<User>().fallback(() => ({ name: 'anon' })).value,
    ).toEqualTypeOf<Just<User>>()
  })

  it('fromNullable folds null into Nothing', () => {
    expectTypeOf(Maybe.fromNullable<string | null>(null).value).toEqualTypeOf<
      MaybeIndex<string>
    >()
  })

  it('fromResult discards the error', () => {
    const r = null as unknown as Result<number, TypeError>
    expectTypeOf(Maybe.fromResult(r).value).toEqualTypeOf<MaybeIndex<number>>()
  })
})

describe('chaining members', () => {
  it('assertJust discharges the Nothing arm mid-chain', () => {
    expectTypeOf(
      Maybe.from(find('u'))
        .assertJust('must exist')
        .map((u) => u.name).value,
    ).toEqualTypeOf<Just<string>>()
  })

  it('orElse discharges Nothing eagerly', () => {
    expectTypeOf(
      Maybe.from(find('u'))
        .map((u) => u.name)
        .orElse('anon').value,
    ).toEqualTypeOf<Just<string>>()
  })

  it('act and the if* pair return this, keeping the held type', () => {
    expectTypeOf(
      Maybe.just('x')
        .act(log)
        .ifJust(log)
        .ifNothing(() => log('none')).value,
    ).toEqualTypeOf<Just<string>>()
  })
})

describe('terminals', () => {
  it('unbox() hands back the held unboxed value', () => {
    expectTypeOf(
      Maybe.from(find('u'))
        .map((u) => u.name)
        .unbox(),
    ).toEqualTypeOf<MaybeIndex<string>>()
  })

  it('unbox(fn) folds', () => {
    expectTypeOf(
      Maybe.from(find('u'))
        .map((u) => u.name)
        .unbox((v) => (v === undefined ? 0 : v.length)),
    ).toEqualTypeOf<number>()
  })
})

describe('guards and narrowing', () => {
  it('the instance predicate narrows the Box reference', () => {
    const box = Maybe.from(find('u'))
    if (box.isJust()) {
      expectTypeOf(box.value).toEqualTypeOf<User>()
    }
  })

  it('a known-Nothing Box maps to a known Nothing', () => {
    const box = Maybe.from(find('u'))
    if (box.isNothing()) {
      expectTypeOf(box.map((): string => 'x').value).toEqualTypeOf<
        Nothing<string>
      >()
    }
  })

  it('a known-Nothing callback parameter is never — the callback provably never runs', () => {
    const box = Maybe.from(find('u'))
    if (box.isNothing()) {
      // @ts-expect-error — the parameter is never; a known-Nothing carries no value to map
      box.map((u) => void u.name)
    }
  })

  it('assertJust on a known-Nothing Box collapses to never — it always throws', () => {
    const box = Maybe.from(find('u'))
    if (box.isNothing()) {
      expectTypeOf(box.assertJust().value).toEqualTypeOf<never>()
    }
  })

  it('the static guard still narrows an unboxed value', () => {
    const v = undefined as MaybeIndex<string>
    if (Maybe.isJust(v)) {
      expectTypeOf(v).toEqualTypeOf<Just<string>>()
    }
  })

  it('the poison overload is soft: a Box handed to the static resolves to never', () => {
    const box = Maybe.from(find('u'))
    expectTypeOf(Maybe.isJust(box)).toEqualTypeOf<never>()
    expectTypeOf(Maybe.isNothing(box)).toEqualTypeOf<never>()
  })
})

describe('what must not compile', () => {
  it('rejects an async map callback through NotAPromise', () => {
    // @ts-expect-error — resolve first (promise/resultify or call/resultify), then compose with .then()
    Maybe.from(find('u')).map(async (u) => u.name)
  })

  it('rejects an async act callback through NotAPromise', () => {
    // @ts-expect-error — a side effect must resolve synchronously
    Maybe.from(find('u')).act(async () => undefined)
  })

  it('rejects an orElse default that does not match the held type', () => {
    const named = Maybe.from(find('u')).map((u) => u.name)
    // @ts-expect-error — the default must be a Just of the held type
    named.orElse(0)
  })

  it('unbox(undefined) is an argument, not a zero-arg call (ADR 0003)', () => {
    // @ts-expect-error — undefined is not a folding callback
    Maybe.from(find('u')).unbox(undefined)
  })

  it('the transience rule is checker-enforced: a Box cannot travel through the type', () => {
    // `Maybe<User>` in type position is the unboxed type (decision 5), so a
    // Box does not fit it — the annotation that would store one is an error.
    // @ts-expect-error — unbox first; the boxed form has no spellable type
    const stored: Maybe<User> = Maybe.from(find('u'))
    void stored
  })

  it('the private constructor closes direct construction', () => {
    // @ts-expect-error — instances come only from the static factories
    void new Maybe()
  })

  it('there is no static map — the statics are ways in and guards only (#42)', () => {
    // @ts-expect-error — use box.map, or the functional maybe/map
    void Maybe.map
  })
})

describe('parity with the /maybe functions', () => {
  const found = find('u')
  const nullable = null as User | null | undefined
  const r = null as unknown as Result<User, TypeError>

  it('the ways in hold what their counterparts return', () => {
    expectTypeOf(Maybe.from(found).unbox()).toEqualTypeOf(free.maybe(found))
    expectTypeOf(Maybe.just(user).unbox()).toEqualTypeOf(free.just(user))
    expectTypeOf(Maybe.fromNullable(nullable).unbox()).toEqualTypeOf(
      free.fromNullable(nullable),
    )
    expectTypeOf(Maybe.fromResult(r).unbox()).toEqualTypeOf(free.fromResult(r))
  })

  it('fromResult takes a plain Error shape as the error arm, and discards it from the type, as the bridge does (structural limit)', () => {
    const shaped = null as unknown as Result<
      User,
      { name: string; message: string }
    >
    expectTypeOf(Maybe.fromResult(shaped).unbox()).toEqualTypeOf<
      MaybeIndex<User>
    >()
    expectTypeOf(free.fromResult(shaped)).toEqualTypeOf<MaybeIndex<User>>()
  })

  it('the static guards and assert narrow as the free ones do', () => {
    if (Maybe.isNothing(found)) {
      expectTypeOf(found).toEqualTypeOf<undefined>()
    } else {
      expectTypeOf(found).toEqualTypeOf<User>()
    }
    expectTypeOf(Maybe.assertJust(found)).toEqualTypeOf(free.assertJust(found))
  })

  it('on a held Maybe, each chaining member holds what its counterpart returns', () => {
    const box = Maybe.from(found)
    const name = (u: User) => u.name
    expectTypeOf(box.map(name).unbox()).toEqualTypeOf(free.map(name, found))
    expectTypeOf(box.andThen(name).unbox()).toEqualTypeOf(
      free.andThen(name, found),
    )
    expectTypeOf(box.orElse(user).unbox()).toEqualTypeOf(
      free.orElse(user, found),
    )
    expectTypeOf(box.fallback(() => user).unbox()).toEqualTypeOf(
      free.fallback(() => user, found),
    )
    expectTypeOf(box.assertJust().unbox()).toEqualTypeOf(free.assertJust(found))
  })

  it('andThen is map in all but name, on every held arm', () => {
    const just = Maybe.just(user)
    const step = (u: User): MaybeIndex<string> => u.name
    expectTypeOf(just.andThen((u) => u.name).unbox()).toEqualTypeOf<string>()
    expectTypeOf(just.andThen(step).unbox()).toEqualTypeOf(
      just.map(step).unbox(),
    )
    const box = Maybe.from(found)
    if (box.isNothing()) {
      expectTypeOf(
        box.andThen((): string => 'x').unbox(),
      ).toEqualTypeOf<undefined>()
    }
  })

  it('a step that may return a Nothing puts the arm back on a held Just', () => {
    const step = (u: User): MaybeIndex<string> => u.name
    expectTypeOf(Maybe.just(user).map(step).unbox()).toEqualTypeOf<
      string | undefined
    >()
  })
})

describe('a wide held value (#232)', () => {
  const wide = null as unknown

  it('an unknown is held split, so its Nothing arm survives a map', () => {
    expectTypeOf(Maybe.from(wide).value).toEqualTypeOf<SplitUnknown>()
    expectTypeOf(Maybe.from(wide).map(() => 'x').value).toEqualTypeOf<
      MaybeIndex<string>
    >()
    expectTypeOf(Maybe.from(wide).andThen(() => 'x').value).toEqualTypeOf<
      MaybeIndex<string>
    >()
    expectTypeOf(Maybe.nothing().value).toEqualTypeOf<SplitUnknown>()
    expectTypeOf(
      Maybe.fromResult(null as unknown as Result<unknown>).value,
    ).toEqualTypeOf<SplitUnknown>()
  })

  it('it matches the free map, which keeps the arm', () => {
    expectTypeOf(
      Maybe.from(wide)
        .map(() => 'x')
        .unbox(),
    ).toEqualTypeOf(free.map(() => 'x', free.maybe(wide)))
  })

  it("known present, a wide value maps to exactly the callback's return", () => {
    expectTypeOf(
      Maybe.from(wide)
        .orElse(1)
        .map(() => 'x').value,
    ).toEqualTypeOf<string>()
    expectTypeOf(
      Maybe.from(wide)
        .assertJust()
        .map(() => 'x').value,
    ).toEqualTypeOf<string>()
    expectTypeOf(Maybe.just(wide).map(() => 'x').value).toEqualTypeOf<string>()
    const box = Maybe.from(wide)
    if (box.isJust()) {
      expectTypeOf(box.value).toEqualTypeOf<NonNullable<unknown> | null>()
      expectTypeOf(box.map(() => 'x').value).toEqualTypeOf<string>()
    }
  })

  it('isNothing narrows it to a known Nothing, not to never', () => {
    const box = Maybe.from(wide)
    if (box.isNothing()) {
      expectTypeOf(box.value).toEqualTypeOf<undefined>()
    }
  })

  it('a wide return is held split, keeping the Nothing it may be', () => {
    expectTypeOf(
      Maybe.just(user).map(() => wide).value,
    ).toEqualTypeOf<SplitUnknown>()
  })

  it('an any stays any for the callbacks, and a map keeps the Nothing arm', () => {
    expectTypeOf(Maybe.from(loose).value).toBeAny()
    Maybe.from(loose).map((x) => {
      expectTypeOf(x).toBeAny()
    })
    expectTypeOf(Maybe.from(loose).map(() => 'x').value).toEqualTypeOf<
      MaybeIndex<string>
    >()
    expectTypeOf(
      Maybe.from(loose)
        .orElse(1)
        .map(() => 'x').value,
    ).toEqualTypeOf<MaybeIndex<string>>()
  })
})

describe('a value known to be absent (#232)', () => {
  it('the ways in hold a known Nothing, undefined, not never', () => {
    expectTypeOf(Maybe.from(undefined).value).toEqualTypeOf<undefined>()
    expectTypeOf(Maybe.just(undefined).value).toEqualTypeOf<undefined>()
    expectTypeOf(Maybe.fromNullable(null).value).toEqualTypeOf<undefined>()
    expectTypeOf(
      Maybe.fromResult(null as unknown as Result<undefined, TypeError>).value,
    ).toEqualTypeOf<undefined>()
    expectTypeOf(Maybe.from(undefined).unbox()).toEqualTypeOf<undefined>()
  })

  it('act receives it, so its callback must accept undefined', () => {
    // @ts-expect-error — act's callback receives the Nothing
    Maybe.from(undefined).act((n: number) => n.toFixed())
    // @ts-expect-error — the same after just
    Maybe.just(undefined).act((n: number) => n.toFixed())
    // @ts-expect-error — and after fromNullable
    Maybe.fromNullable(null).act((n: number) => n.toFixed())
    expectTypeOf(
      Maybe.from(undefined).act(log).value,
    ).toEqualTypeOf<undefined>()
  })

  it('it is the Box isNothing narrows to, and maps to a known Nothing', () => {
    expectTypeOf(
      Maybe.from(undefined).map((): string => 'x').value,
    ).toEqualTypeOf<Nothing<string>>()
  })

  it('the free functions still type it never: the Box holds what runs (ADR 0005, 2026-12-27)', () => {
    expectTypeOf(free.maybe(undefined)).toEqualTypeOf<never>()
    expectTypeOf(free.just(undefined)).toEqualTypeOf<never>()
    expectTypeOf(free.fromNullable(null)).toEqualTypeOf<never>()
  })
})

describe('what each callback receives', () => {
  const box = Maybe.from(find('u'))

  it('map, andThen and ifJust receive the Just, never undefined', () => {
    box.map((u) => {
      expectTypeOf(u).toEqualTypeOf<User>()
      return 0
    })
    box.andThen((u) => {
      expectTypeOf(u).toEqualTypeOf<User>()
      return 0
    })
    box.ifJust((u) => {
      expectTypeOf(u).toEqualTypeOf<User>()
    })
  })

  it('act and the folding unbox receive the whole held value', () => {
    box.act((u) => {
      expectTypeOf(u).toEqualTypeOf<User | undefined>()
    })
    box.unbox((u) => {
      expectTypeOf(u).toEqualTypeOf<User | undefined>()
    })
  })

  it('ifNothing and fallback receive no argument', () => {
    // @ts-expect-error — a Nothing carries nothing to inspect
    box.ifNothing((_: undefined) => 0)
    // @ts-expect-error — a Nothing carries nothing to inspect
    box.fallback((_: undefined) => user)
  })
})

describe('the synchronous-only rule, on the members not covered above', () => {
  const box = Maybe.from(find('u'))

  it('refuses an async callback', () => {
    // @ts-expect-error — resolve first, then compose with .then()
    box.andThen(async (u) => u.name)
    // @ts-expect-error — a side effect must resolve synchronously
    box.ifJust(async (u) => u.name)
    // @ts-expect-error — a side effect must resolve synchronously
    box.ifNothing(async () => 0)
  })

  it('refuses a fallback of the wrong type, async ones included', () => {
    // @ts-expect-error — the default must be a Just of the held type
    box.fallback(() => 0)
    // @ts-expect-error — a promise is not a Just of the held type
    box.fallback(async () => user)
  })
})

describe('the merged name', () => {
  it('the type meaning is the module type, at the module arity', () => {
    expectTypeOf<Maybe<string>>().toEqualTypeOf<MaybeIndex<string>>()
  })

  it('the alias restates the arity: the type argument is required', () => {
    // @ts-expect-error — bare Maybe does not resolve, exactly like the module type
    expectTypeOf<Maybe>().toBeUnknown()
  })
})
