import { describe, expectTypeOf, it } from 'vitest'
import { Maybe } from './box.js'
import { pipe } from '../fn/index.js'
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

  it('an unknown is held as the free functions return it', () => {
    expectTypeOf(Maybe.from(wide).value).toEqualTypeOf<unknown>()
    expectTypeOf(Maybe.just(wide).value).toEqualTypeOf<unknown>()
    expectTypeOf(Maybe.nothing().value).toEqualTypeOf<unknown>()
    expectTypeOf(
      Maybe.fromResult(null as unknown as Result<unknown>).value,
    ).toEqualTypeOf<unknown>()
  })

  it('its arms read split, so a map keeps the Nothing arm', () => {
    expectTypeOf(Maybe.from(wide).map(() => 'x').value).toEqualTypeOf<
      MaybeIndex<string>
    >()
    expectTypeOf(Maybe.from(wide).andThen(() => 'x').value).toEqualTypeOf<
      MaybeIndex<string>
    >()
    expectTypeOf(
      Maybe.from(wide)
        .map(() => 'x')
        .unbox(),
    ).toEqualTypeOf(free.map(() => 'x', free.maybe(wide)))
  })

  it('through just as well: just keeps whatever it is given', () => {
    expectTypeOf(Maybe.just(wide).map(() => 'x').value).toEqualTypeOf<
      MaybeIndex<string>
    >()
    expectTypeOf(Maybe.just(user).map(() => 'x').value).toEqualTypeOf<string>()
  })

  it('known present, a wide value still reads unknown, so a later map keeps the Nothing arm', () => {
    expectTypeOf(
      Maybe.from(wide)
        .orElse(1)
        .map(() => 'x').value,
    ).toEqualTypeOf<MaybeIndex<string>>()
    expectTypeOf(
      Maybe.from(wide)
        .assertJust()
        .map(() => 'x').value,
    ).toEqualTypeOf<MaybeIndex<string>>()
    const box = Maybe.from(wide)
    if (box.isJust()) {
      expectTypeOf(box.value).toEqualTypeOf<unknown>()
    }
  })

  it('callbacks over its Just arm receive unknown', () => {
    Maybe.from(wide).map((x) => {
      expectTypeOf(x).toEqualTypeOf<unknown>()
    })
    Maybe.from(wide).ifJust((x) => {
      expectTypeOf(x).toEqualTypeOf<unknown>()
    })
  })

  it('a default is any unknown, as the free orElse takes', () => {
    expectTypeOf(Maybe.from(wide).orElse(wide).value).toEqualTypeOf<unknown>()
    expectTypeOf(
      Maybe.from(wide).fallback(() => null).value,
    ).toEqualTypeOf<unknown>()
    expectTypeOf(free.orElse(wide, free.maybe(wide))).toEqualTypeOf<unknown>()
  })

  it('isNothing narrows it to a known Nothing, not to never', () => {
    const box = Maybe.from(wide)
    if (box.isNothing()) {
      expectTypeOf(box.value).toEqualTypeOf<undefined>()
      // @ts-expect-error — act receives the known Nothing
      box.act((n: number) => n.toFixed())
    }
  })

  it('a wide return is held as is, and keeps the Nothing it may be', () => {
    expectTypeOf(
      Maybe.just(user).map(() => wide).value,
    ).toEqualTypeOf<unknown>()
    expectTypeOf(
      Maybe.just('x').andThen(() => wide).value,
    ).toEqualTypeOf<unknown>()
    expectTypeOf(
      Maybe.just(user)
        .map(() => wide)
        .map(() => 'x').value,
    ).toEqualTypeOf<MaybeIndex<string>>()
  })

  it('a void return keeps its Nothing arm and reads as void', () => {
    const box = Maybe.just(1).map((): void => undefined)
    expectTypeOf(box.value).toEqualTypeOf<void>()
    expectTypeOf(box.map(() => 'x').value).toEqualTypeOf<MaybeIndex<string>>()
    expectTypeOf(box.assertJust().value).toEqualTypeOf<void>()
    const returnsNull: () => void = () => null
    const held = Maybe.just(1).map(returnsNull).assertJust()
    // @ts-expect-error — a void return may be null, so it is not an object
    const present: NonNullable<unknown> = held.value
    expectTypeOf(present).toEqualTypeOf<NonNullable<unknown>>()
    if (box.isNothing()) {
      expectTypeOf(box.value).toEqualTypeOf<undefined>()
      // @ts-expect-error — act receives the known Nothing
      box.act((n: number) => n.toFixed())
    }
  })
})

describe('a held any (#232)', () => {
  it('stays any, through the callbacks and a map', () => {
    expectTypeOf(Maybe.from(loose).value).toBeAny()
    expectTypeOf(Maybe.just(loose).value).toBeAny()
    expectTypeOf(Maybe.fromNullable(loose).value).toBeAny()
    expectTypeOf(Maybe.fromResult(loose).value).toBeAny()
    Maybe.from(loose).map((x) => {
      expectTypeOf(x).toBeAny()
    })
    expectTypeOf(Maybe.from(loose).map(() => 'x').value).toBeAny()
  })

  it('a Result of any bridges as any', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- pins how a Result<any> bridges
    const parsed: Result<any> = 42
    expectTypeOf(Maybe.fromResult(parsed).value).toBeAny()
    Maybe.fromResult(loose).map((o) => {
      expectTypeOf(o).toBeAny()
    })
  })

  it('isJust and isNothing leave it any', () => {
    const box = Maybe.from(loose)
    if (box.isJust()) {
      expectTypeOf(box.value).toBeAny()
    }
    if (box.isNothing()) {
      expectTypeOf(box.value).toBeAny()
    }
  })
})

describe('a value known to be absent (ADR 0005, wart 12)', () => {
  it('the ways in type it never, as the free functions do', () => {
    expectTypeOf(Maybe.from(undefined).value).toEqualTypeOf<never>()
    expectTypeOf(Maybe.just(undefined).value).toEqualTypeOf<never>()
    expectTypeOf(Maybe.fromNullable(null).value).toEqualTypeOf<never>()
    expectTypeOf(
      Maybe.fromResult(null as unknown as Result<undefined, TypeError>).value,
    ).toEqualTypeOf<never>()
    expectTypeOf(
      Maybe.fromResult(null as unknown as Result<never, TypeError>).value,
    ).toEqualTypeOf<never>()
    expectTypeOf(free.maybe(undefined)).toEqualTypeOf<never>()
    expectTypeOf(free.just(undefined)).toEqualTypeOf<never>()
    expectTypeOf(free.fromNullable(null)).toEqualTypeOf<never>()
    expectTypeOf(
      free.fromResult(null as unknown as Result<never, TypeError>),
    ).toEqualTypeOf<never>()
  })

  it('a map of it holds undefined, so what it holds is not taken as present', () => {
    expectTypeOf(
      Maybe.from(undefined)
        .map(() => 123)
        .unbox(),
    ).toEqualTypeOf<undefined>()
    expectTypeOf(
      Maybe.from(undefined)
        .andThen(() => 123)
        .unbox(),
    ).toEqualTypeOf<undefined>()
    const mapped = Maybe.from(undefined).map(() => 42)
    const chained = Maybe.from(undefined).andThen(() => 42)
    // @ts-expect-error — the mapped Box holds the Nothing
    mapped.act((n: number) => n.toFixed())
    // @ts-expect-error — the same through andThen
    chained.act((n: number) => n.toFixed())
  })

  it('so does an explicit undefined type argument', () => {
    expectTypeOf(Maybe.just<undefined>(undefined).value).toEqualTypeOf<never>()
    expectTypeOf(Maybe.from<undefined>(undefined).value).toEqualTypeOf<never>()
    expectTypeOf(Maybe.nothing<undefined>().value).toEqualTypeOf<never>()
    expectTypeOf(Maybe.fromNullable<null>(null).value).toEqualTypeOf<never>()
  })

  it('an Error-shaped success is still a Just, not taken as absent', () => {
    interface Notice {
      id: string
      name: string
      message: string
    }
    const found = null as unknown as Notice | undefined
    expectTypeOf(Maybe.fromResult(found).value).toEqualTypeOf<
      MaybeIndex<Notice>
    >()
  })
})

describe('generic callers (#232)', () => {
  it('the ways in hold Maybe<T> and Just<T> for an unresolved T', () => {
    function from<T>(x: T | undefined): MaybeIndex<T> {
      return Maybe.from(x).value
    }
    function justOf<T extends string>(x: T): Just<T> {
      return Maybe.just(x).value
    }
    function nullable<T>(x: T | null | undefined): MaybeIndex<NonNullable<T>> {
      return Maybe.fromNullable(x).value
    }
    function bridged<T>(r: Result<T>): MaybeIndex<T> {
      return Maybe.fromResult(r).value
    }
    expectTypeOf(from<User>).returns.toEqualTypeOf<MaybeIndex<User>>()
    expectTypeOf(justOf<'a'>).returns.toEqualTypeOf<'a'>()
    expectTypeOf(nullable<User>).returns.toEqualTypeOf<MaybeIndex<User>>()
    expectTypeOf(bridged<User>).returns.toEqualTypeOf<MaybeIndex<User>>()
  })

  it('the members take callbacks over the unresolved T', () => {
    function ids<T extends { id: string }>(x: T | undefined) {
      return Maybe.from(x).map((u) => u.id).value
    }
    function each<X>(x: X | undefined, f: (x: X) => void) {
      Maybe.from(x).ifJust(f)
    }
    function whole<X>(x: X | undefined) {
      Maybe.from(x).act((m: X | undefined) => m)
    }
    expectTypeOf(ids<{ id: string }>).returns.toEqualTypeOf<
      MaybeIndex<string>
    >()
    expectTypeOf(each<User>).returns.toEqualTypeOf<void>()
    expectTypeOf(whole<User>).returns.toEqualTypeOf<void>()
  })

  it('the narrowed and mapped held types flow back out to T', () => {
    function narrowed<T extends NonNullable<unknown>>(
      x: T | undefined,
    ): T | undefined {
      const box = Maybe.from(x)
      if (box.isJust()) return box.value
      return undefined
    }
    function folded<T extends NonNullable<unknown>>(
      x: T | null | undefined,
    ): T | undefined {
      const box = Maybe.fromNullable(x)
      if (box.isJust()) return box.value
      return undefined
    }
    function mapped<T extends NonNullable<unknown>>(
      x: T | undefined,
    ): T | undefined {
      return Maybe.from(x).map((y) => y).value
    }
    function asMaybe<T>(x: T | undefined): MaybeIndex<T> {
      return Maybe.from(x).map((y) => y).value
    }
    function twice<T>(x: T | undefined): MaybeIndex<T> {
      return Maybe.from(x)
        .map((y) => y)
        .map((y) => y).value
    }
    function chained<T>(x: T | undefined): MaybeIndex<T> {
      return Maybe.from(x)
        .andThen((y) => y)
        .unbox()
    }
    function absent<T>(x: T | undefined): undefined {
      const box = Maybe.from(x)
      if (box.isNothing()) {
        let missing: undefined
        box.act((v) => {
          missing = v
        })
        return missing
      }
      return undefined
    }
    expectTypeOf(narrowed<User>).returns.toEqualTypeOf<User | undefined>()
    expectTypeOf(folded<User>).returns.toEqualTypeOf<User | undefined>()
    expectTypeOf(mapped<User>).returns.toEqualTypeOf<User | undefined>()
    expectTypeOf(asMaybe<User>).returns.toEqualTypeOf<MaybeIndex<User>>()
    expectTypeOf(twice<User>).returns.toEqualTypeOf<MaybeIndex<User>>()
    expectTypeOf(chained<User>).returns.toEqualTypeOf<MaybeIndex<User>>()
    expectTypeOf(absent<User>).returns.toEqualTypeOf<undefined>()
  })

  it('a default typed over T recovers the Box', () => {
    function recover<T>(
      x: T | undefined,
      d: Just<Exclude<MaybeIndex<T>, undefined>>,
    ) {
      return Maybe.from(x).orElse(d).value
    }
    function lazily<T>(
      x: T | undefined,
      d: Just<Exclude<MaybeIndex<T>, undefined>>,
    ) {
      return Maybe.from(x).fallback(() => d).value
    }
    expectTypeOf(recover<User>).returns.toEqualTypeOf<User>()
    expectTypeOf(lazily<User>).returns.toEqualTypeOf<User>()
  })
})

describe('point-free (#232)', () => {
  it('the factories pass as values and keep their inference', () => {
    /* eslint-disable @typescript-eslint/unbound-method -- the static factories use no `this`; passing them is what this pins */
    const found = [null as unknown as User | undefined]
    const results = [null as unknown as Result<User>]
    expectTypeOf(found.map(Maybe.from).map((b) => b.value)).toEqualTypeOf<
      MaybeIndex<User>[]
    >()
    const users = [user]
    expectTypeOf(users.map(Maybe.just).map((b) => b.value)).toEqualTypeOf<
      User[]
    >()
    expectTypeOf(
      results.map(Maybe.fromResult).map((b) => b.value),
    ).toEqualTypeOf<MaybeIndex<User>[]>()
    expectTypeOf(
      pipe(find('u'), Maybe.from, (b) => b.map((u) => u.name).value),
    ).toEqualTypeOf<MaybeIndex<string>>()
    /* eslint-enable @typescript-eslint/unbound-method */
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
