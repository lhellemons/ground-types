import { describe, expectTypeOf, it } from 'vitest'
import {
  attempt,
  collect,
  failure,
  isFailure,
  map,
  success,
  tryCatch,
} from './index.js'
import type {
  AttemptGuard,
  CollectGuard,
  Failure,
  NotAGenerator,
  NotAPromise,
  Parts,
  PartsGuard,
  Result,
  Take,
} from './index.js'
import type { Branded } from '../brand/index.js'
import { map as mapMaybe } from '../maybe/index.js'

/** One typed error per part, as a domain would have. */
class InvalidId extends Error {
  readonly kind = 'InvalidId' as const
}
class InvalidCount extends Error {
  readonly kind = 'InvalidCount' as const
}
class InvalidName extends Error {
  readonly kind = 'InvalidName' as const
}

type Id = Branded<string, 'Id'>
type Count = Branded<number, 'Count'>
type Name = Branded<string, 'Name'>

declare function id(raw: string): Result<Id, InvalidId>
declare function count(raw: number): Result<Count, InvalidCount>
declare function name(raw: string): Result<Name, InvalidName>

interface ShapeOfId {
  id: Result<Id, InvalidId>
}
declare const readonlyList: readonly Result<Id, InvalidId>[]
declare const withOptional: {
  id: Result<Id, InvalidId>
  n?: Result<Count, InvalidCount>
}
declare const maybeId: Result<Id | undefined, InvalidId>
declare const alias: { id: Result<Id, InvalidId> }
declare const shape: ShapeOfId
declare const unknownPart: unknown
declare const maybePlain: string | object
declare const dto: { id: string; size: number }
declare const objectValue: Result<object, InvalidId>
declare const pending: Promise<Result<Id, InvalidId>>
declare const asDictionary: Record<string, Result<Count, InvalidCount>>
declare const asObject: object
declare const resultOrMessage:
  Result<Id, InvalidId | InvalidCount> | { message: string }
declare const listWithId: Result<Count, InvalidCount>[] & {
  id: Result<Id, InvalidId>
}
declare const tupleWithId: [Result<Count, InvalidCount>] & {
  id: Result<Id, InvalidId>
}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the case under test: a part typed {}
declare const asEmpty: {}
declare const asVoid: void
declare const optionalTuple: readonly [
  Result<Id, InvalidId>,
  Result<Count, InvalidCount>?,
]
declare const onlyOptional: [Result<Id, InvalidId>?]
// eslint-disable-next-line @typescript-eslint/no-wrapper-object-types -- the case under test: a part typed Object
declare const asBigObject: Object
declare const numberDictionary: Record<number, Result<Count, InvalidCount>>
declare const indexedWithDeclared: {
  [key: string]: unknown
  id: Result<string, InvalidId>
}
declare const intersectedWithDeclared: Record<string, unknown> & {
  id: Result<string, InvalidId>
}
declare const numberIndexed: { [key: number]: Result<Count, InvalidCount> }
declare const stringIndexed: Record<string, Result<Count, InvalidCount>>
declare const underlyingError: Result<number, Error>
class MemberlessB extends Error {}
declare const memberlessB: Result<number, MemberlessB>
class WithKind extends Error {
  readonly kind = 'WithKind' as const
}
declare const withKind: Result<number, WithKind>
declare const narrowView: { id: Result<string, InvalidId> }
declare const narrowestView: { id: string }
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the case under test: a Result whose value type is any
declare const anyResult: Result<any, InvalidCount>
declare function nameOf(raw: string): Result<string, InvalidName>
// @ts-expect-error - these parts unboxed fit Error
const collectNamed = () => collect({ name: nameOf('a'), message: nameOf('b') })
declare const plainAuthor: { name: string; message: string }
declare const numberResults: Result<number, InvalidId>[]
declare const variadic: [
  Result<Id, InvalidId>,
  ...Result<Count, InvalidCount>[],
]
declare const idList: Result<Id, InvalidId>[]
declare const brandedList: Branded<Result<Id, InvalidId>[], 'Ids'>
declare const listWithExtra: Result<Id, InvalidId>[] & {
  extra: Result<Count, InvalidCount>
}
class IdList extends Array<Result<Id, InvalidId>> {
  extra = 1
}
declare const optionalThenRest: [
  Result<Id, InvalidId>?,
  ...Result<Count, InvalidCount>[],
]
declare const restThenLast: [
  ...Result<Count, InvalidCount>[],
  Result<Id, InvalidId>,
]
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the case under test: a part typed any
declare const loose: any

declare const indexedWithPending: {
  [key: string]: unknown
  p: typeof pending
}
declare const pendingDictionary: Record<string, typeof pending>
declare const pendingByNumber: { [key: number]: typeof pending }
declare const errorShapedOrId:
  { name: string; message: string } | { id: Result<Id, InvalidId> }
declare const idOrCount:
  { id: Result<Id, InvalidId> } | { n: Result<Count, InvalidCount> }
declare const allOptional: { nick?: string }
declare const bySymbol: Record<symbol, unknown>
declare const byAnyKey: Record<PropertyKey, unknown>
declare const markedBySymbol: Result<Record<symbol, unknown>, InvalidId>
declare const markedByAnyKey: Result<Record<PropertyKey, unknown>, InvalidId>
declare const messageOnly: { message: string }
declare const brandedPair: Branded<
  [Result<Id, InvalidId>, Result<Count, InvalidCount>],
  'Pair'
>
declare const idsByKey: Record<string, Result<Id, InvalidId>>

/** Every member of `Expected` is in `Actual` and nothing else is. */
type SameMembers<Actual, Expected> = [Actual] extends [Expected]
  ? [Expected] extends [Actual]
    ? true
    : false
  : false

describe('collect', () => {
  it('reads an object of parts: unboxed readonly value, exact error union', () => {
    const r = collect({ id: id('a'), n: count(1), label: name('x') })
    expectTypeOf(r).toEqualTypeOf<
      Result<
        { readonly id: Id; readonly n: Count; readonly label: Name },
        InvalidId | InvalidCount | InvalidName
      >
    >()
  })

  it('reads a tuple', () => {
    const r = collect([id('a'), count(1)])
    expectTypeOf(r).toEqualTypeOf<
      Result<readonly [Id, Count], InvalidId | InvalidCount>
    >()
  })

  it('reads a list', () => {
    const r = collect(['a', 'b'].map(id))
    expectTypeOf(r).toEqualTypeOf<Result<readonly Id[], InvalidId>>()
  })

  it('reads a readonly list and an object of parts with an optional member', () => {
    expectTypeOf(collect(readonlyList)).toEqualTypeOf<
      Result<readonly Id[], InvalidId>
    >()
    expectTypeOf(collect(withOptional)).toEqualTypeOf<
      Result<
        { readonly id: Id; readonly n?: Count | undefined },
        InvalidId | InvalidCount
      >
    >()
  })

  it('pins every member of the union: none missing, none extra, no collapse to never', () => {
    const o = collect({ id: id('a'), n: count(1) })
    const t = collect([id('a'), count(1)])
    const l = collect(idList)
    void [o, t, l]
    type OError = Extract<typeof o, Error>
    type TError = Extract<typeof t, Error>
    type LError = Extract<typeof l, Error>
    expectTypeOf<
      SameMembers<OError, InvalidId | InvalidCount>
    >().toEqualTypeOf<true>()
    expectTypeOf<
      SameMembers<TError, InvalidId | InvalidCount>
    >().toEqualTypeOf<true>()
    expectTypeOf<SameMembers<LError, InvalidId>>().toEqualTypeOf<true>()
    expectTypeOf<OError>().not.toBeNever()
  })

  it('passes a plain member through, in the value type and with no error of its own', () => {
    const r = collect({ id: id('a'), version: 2, tags: ['a'] })
    expectTypeOf(r).toEqualTypeOf<
      Result<
        { readonly id: Id; readonly version: number; readonly tags: string[] },
        InvalidId
      >
    >()
    expectTypeOf(collect([id('a'), 5])).toEqualTypeOf<
      Result<readonly [Id, number], InvalidId>
    >()
  })

  it('an object whose parts cannot fail is a Result with a never error', () => {
    const r = collect({ n: 1, s: 'x' })
    expectTypeOf(r).toEqualTypeOf<
      Result<{ readonly n: number; readonly s: string }, never>
    >()
  })

  it('nests: a collect is a part of another', () => {
    const r = collect({ id: id('a'), inner: collect([count(1), name('x')]) })
    expectTypeOf(r).toEqualTypeOf<
      Result<
        { readonly id: Id; readonly inner: readonly [Count, Name] },
        InvalidId | InvalidCount | InvalidName
      >
    >()
  })

  it('refuses a symbol-keyed member of an object of parts', () => {
    const key = Symbol('part')
    // @ts-expect-error - a symbol-keyed member is neither read nor typed
    collect({ id: id('a'), [key]: id('b') })
  })

  it('refuses a __proto__ member, which a literal would use to set the prototype', () => {
    // @ts-expect-error - a literal's __proto__ is not a member
    collect({ id: id('a'), __proto__: id('b') })
    const parsed = JSON.parse('{}') as Record<string, Result<Id, InvalidId>>
    expectTypeOf(collect(parsed)).toEqualTypeOf<
      Result<{ readonly [key: string]: Id }, InvalidId>
    >()
  })

  it('a generic function over collect repeats its constraint, Parts and CollectGuard', () => {
    const wrap = <P extends Parts & CollectGuard<P>>(parts: P) => collect(parts)
    expectTypeOf(wrap([id('a')])).toEqualTypeOf<
      Result<readonly [Id], InvalidId>
    >()
  })

  it('takes the type of an object literal or a type alias, not an interface', () => {
    expectTypeOf(collect(alias)).toEqualTypeOf<
      Result<{ readonly id: Id }, InvalidId>
    >()
    // @ts-expect-error - an interface has no implicit index signature
    collect(shape)
  })

  it('refuses a non-parts argument', () => {
    // @ts-expect-error - a number is not an object of parts
    collect(1)
    // @ts-expect-error - a string is not an object of parts
    collect('a')
    // @ts-expect-error - a Map is not an object of parts
    collect(new Map())
  })

  it('an object of parts passed through a narrower type types only the declared error', () => {
    expectTypeOf(collect(narrowView)).toEqualTypeOf<
      Result<{ readonly id: string }, InvalidId>
    >()
    expectTypeOf(collect(narrowestView)).toEqualTypeOf<
      Result<{ readonly id: string }, never>
    >()
  })

  it('a plain member whose type may hold an Error adds Error to the error type', () => {
    expectTypeOf(collect({ x: unknownPart })).toEqualTypeOf<
      Result<{ readonly x: unknown }, Error>
    >()
    expectTypeOf(collect({ x: asObject })).toEqualTypeOf<
      Result<{ readonly x: object }, Error>
    >()
    expectTypeOf(collect({ x: asEmpty })).toEqualTypeOf<
      // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the case under test
      Result<{ readonly x: {} }, Error>
    >()
    expectTypeOf(collect([asDictionary])).toEqualTypeOf<
      Result<readonly [Record<string, Result<Count, InvalidCount>>], Error>
    >()
    expectTypeOf(collect({ x: maybePlain })).toEqualTypeOf<
      Result<{ readonly x: string | object }, Error>
    >()
  })

  it('a plain member that cannot hold an Error adds nothing: a primitive, a DTO, a nullish value, void', () => {
    expectTypeOf(
      collect({ a: 'x', b: 1, c: dto, d: undefined, e: asVoid }),
    ).toEqualTypeOf<
      Result<
        {
          readonly a: string
          readonly b: number
          readonly c: { id: string; size: number }
          readonly d: undefined
          readonly e: void
        },
        never
      >
    >()
  })

  it('a Result member whose value type may hold an Error adds nothing beyond its own error', () => {
    expectTypeOf(collect({ x: objectValue })).toEqualTypeOf<
      Result<{ readonly x: object }, InvalidId>
    >()
  })

  it('a declared member keeps its error next to an index signature, and number keys count', () => {
    expectTypeOf(collect(indexedWithDeclared)).toEqualTypeOf<
      Result<
        { readonly [key: string]: unknown; readonly id: string },
        InvalidId | Error
      >
    >()
    expectTypeOf(collect(intersectedWithDeclared)).toEqualTypeOf<
      Result<
        { readonly [key: string]: unknown; readonly id: string },
        InvalidId | Error
      >
    >()
    expectTypeOf(collect({ 0: id('a'), 1: count(1) })).toEqualTypeOf<
      Result<{ readonly 0: Id; readonly 1: Count }, InvalidId | InvalidCount>
    >()
    expectTypeOf(collect(numberIndexed)).toEqualTypeOf<
      Result<{ readonly [key: number]: Count }, InvalidCount>
    >()
    expectTypeOf(collect(stringIndexed)).toEqualTypeOf<
      Result<{ readonly [key: string]: Count }, InvalidCount>
    >()
  })

  it('call sites with a concrete type argument keep the error type of a list that is generic in its element type', () => {
    const parseAll = <T>(
      raws: string[],
      parse: (raw: string) => Result<T, InvalidId>,
    ) => collect(raws.map(parse))
    expectTypeOf(parseAll<Id>(['a'], id)).toEqualTypeOf<
      Result<readonly Id[], InvalidId>
    >()
    const viaE = <E extends Error>(results: Result<number, E>[]) =>
      collect(results)
    expectTypeOf(viaE(numberResults)).toEqualTypeOf<
      Result<readonly number[], InvalidId>
    >()
    const readonlyViaE = <E extends Error>(
      results: readonly Result<number, E>[],
    ) => collect(results)
    expectTypeOf(readonlyViaE(numberResults)).toEqualTypeOf<
      Result<readonly number[], InvalidId>
    >()
    const viaBuild = <T>(
      raws: string[],
      parse: (raw: string) => Result<T, InvalidId>,
    ) => collect(raws.map(parse), (parsed) => parsed.length)
    expectTypeOf(viaBuild<Id>(['a'], id)).toEqualTypeOf<
      Result<number, InvalidId>
    >()
  })

  it('a generic object of parts keeps its error type', () => {
    const viaObject = <T>(parse: () => Result<T, InvalidId>) =>
      collect({ a: parse(), n: 1 })
    expectTypeOf(viaObject<Id>(() => id('a'))).toEqualTypeOf<
      Result<{ readonly a: Id; readonly n: number }, InvalidId>
    >()
  })

  it('reads a list intersected with another type, or an Array subclass, as a readonly list of its element values', () => {
    expectTypeOf(collect(brandedList)).toEqualTypeOf<
      Result<readonly Id[], InvalidId>
    >()
    expectTypeOf(collect(listWithExtra)).toEqualTypeOf<
      Result<readonly Id[], InvalidId>
    >()
    expectTypeOf(collect(new IdList())).toEqualTypeOf<
      Result<readonly Id[], InvalidId>
    >()
    const r = collect(brandedList)
    if (!isFailure(r)) {
      expectTypeOf(r.map((v) => v)).toEqualTypeOf<Id[]>()
    }
  })

  it('keeps the positions of a tuple with an optional element before its rest, or one after it', () => {
    expectTypeOf(collect(optionalThenRest)).toEqualTypeOf<
      Result<readonly [(Id | undefined)?, ...Count[]], InvalidId | InvalidCount>
    >()
    expectTypeOf(collect(restThenLast)).toEqualTypeOf<
      Result<readonly [...Count[], Id], InvalidId | InvalidCount>
    >()
  })

  it('a variadic tuple keeps the error of its rest elements', () => {
    expectTypeOf(collect(variadic)).toEqualTypeOf<
      Result<readonly [Id, ...Count[]], InvalidId | InvalidCount>
    >()
  })

  it('an optional tuple element keeps the error types of every element', () => {
    expectTypeOf(collect(optionalTuple)).toEqualTypeOf<
      Result<readonly [Id, (Count | undefined)?], InvalidId | InvalidCount>
    >()
    expectTypeOf(collect(onlyOptional)).toEqualTypeOf<
      Result<readonly [(Id | undefined)?], InvalidId>
    >()
  })

  it('a plain member shaped like an Error is typed as an error and its value as never', () => {
    expectTypeOf(collect({ id: id('a'), author: plainAuthor })).toEqualTypeOf<
      Result<
        { readonly id: Id; readonly author: never },
        InvalidId | { name: string; message: string }
      >
    >()
  })

  it('refuses an object of parts whose unboxed value fits Error, as success and map do', () => {
    // @ts-expect-error - success refuses a value shaped like an Error
    success({ name: 'n', message: 'm', level: 1 })
    // @ts-expect-error - these parts unboxed fit Error
    collect({ name: 'n', message: 'm', level: 1 })
    expectTypeOf<
      CollectGuard<{
        name: Result<string, InvalidName>
        message: Result<string, InvalidName>
      }>
    >().toEqualTypeOf<'These parts unboxed fit Error, so their Success could not be told from a Failure — see docs/adr/0001-unboxed-maybe-and-result.md'>()
    expectTypeOf<CollectGuard<{ id: Result<Id, InvalidId> }>>().toBeUnknown()
    void collectNamed
  })

  it('an unknown member keeps the other parts error types next to its Error', () => {
    expectTypeOf(collect({ id: id('a'), x: unknownPart })).toEqualTypeOf<
      Result<{ readonly id: Id; readonly x: unknown }, InvalidId | Error>
    >()
    expectTypeOf(collect([id('a'), unknownPart])).toEqualTypeOf<
      Result<readonly [Id, unknown], InvalidId | Error>
    >()
    expectTypeOf(
      collect({ id: id('a'), x: unknownPart }, ({ id }) => id),
    ).toEqualTypeOf<Result<Id, InvalidId | Error>>()
    expectTypeOf(collect([unknownPart])).toEqualTypeOf<
      Result<readonly [unknown], Error>
    >()
  })

  it('refuses a Promise or other thenable member, in an object of parts, a tuple or a list', () => {
    // @ts-expect-error - resolve it first
    collect({ p: pending })
    // @ts-expect-error - in a tuple too
    collect([id('a'), pending])
    // @ts-expect-error - and in a list
    collect([pending, pending].slice())
    // @ts-expect-error - a thenable that is not a Promise
    collect({ t: { then: (): void => undefined } })
    expectTypeOf<
      CollectGuard<{ p: typeof pending }>
    >().toEqualTypeOf<'A part is a Promise (or thenable) — resolve it first with promise/resultify or call/resultify, then compose with .then()'>()
  })

  it('judges each member on its own: an unknown or any sibling hides no Promise', () => {
    // @ts-expect-error - next to an unknown member
    collect({ id: id('a'), meta: unknownPart, saved: pending })
    // @ts-expect-error - in a tuple
    collect([unknownPart, pending])
    // @ts-expect-error - next to an any element
    collect([loose, pending])
    // @ts-expect-error - next to an any member
    collect({ loose, saved: pending })
    // @ts-expect-error - a declared member next to an index signature of unknown
    collect(indexedWithPending)
    // @ts-expect-error - an index signature's own type
    collect(pendingDictionary)
    // @ts-expect-error - a number index signature's own type
    collect(pendingByNumber)
    // @ts-expect-error - with a build too
    collect({ x: unknownPart, saved: pending }, ({ saved }) => [saved])
    // @ts-expect-error - with a build, next to an any element
    collect([loose, pending], () => 1)
    // @ts-expect-error - with a build and an index signature
    collect(indexedWithPending, () => 1)
    // @ts-expect-error - with a build and no sibling
    collect({ saved: pending }, () => 1)
    expectTypeOf<CollectGuard<{ x: unknown }>>().toBeUnknown()
    expectTypeOf<CollectGuard<[unknown, typeof loose]>>().toBeUnknown()
    expectTypeOf<CollectGuard<(typeof loose)[]>>().toBeUnknown()
    expectTypeOf<CollectGuard<unknown[]>>().toBeUnknown()
  })

  it('refuses a union of parts with an arm whose unboxed value fits Error', () => {
    // @ts-expect-error - the first arm unboxed fits Error
    collect(errorShapedOrId)
    expectTypeOf(collect(idOrCount)).toEqualTypeOf<
      Result<
        { readonly id: Id } | { readonly n: Count },
        InvalidId | InvalidCount
      >
    >()
  })

  it('accepts, with a build, parts whose unboxed value fits Error: the Success is what build returns', () => {
    const notice = collect(
      { name: nameOf('a'), message: nameOf('b') },
      ({ name, message }) => [name, message],
    )
    expectTypeOf(notice).toEqualTypeOf<Result<string[], InvalidName>>()
    expectTypeOf(collect({ name: 'n', message: 'm' }, () => 1)).toEqualTypeOf<
      Result<number, never>
    >()
    expectTypeOf(collect(errorShapedOrId, () => 1)).toEqualTypeOf<
      Result<number, InvalidId>
    >()
    expectTypeOf<PartsGuard<{ name: string; message: string }>>().toBeUnknown()
    // @ts-expect-error - a Promise member is still refused
    collect({ name: 'n', message: 'm', saved: pending }, () => 1)
    // @ts-expect-error - and a build's own value may not fit Error as a whole
    collect({ name: nameOf('a'), message: nameOf('b') }, (parts) => parts)
  })

  it('a generic function over collect with a build repeats its constraint, Parts and PartsGuard', () => {
    const countKeys = <P extends Parts & PartsGuard<P>>(parts: P) =>
      collect(parts, (all) => Object.keys(all).length)
    void countKeys({ name: nameOf('a'), message: nameOf('b') })
    // @ts-expect-error - a Promise part
    void countKeys({ p: pending })
  })

  it('a plain member with a symbol index signature adds Error, and a marked Success with one adds nothing', () => {
    expectTypeOf(collect({ x: bySymbol })).toEqualTypeOf<
      Result<{ readonly x: Record<symbol, unknown> }, Error>
    >()
    expectTypeOf(collect({ x: byAnyKey })).toEqualTypeOf<
      Result<{ readonly x: Record<PropertyKey, unknown> }, Error>
    >()
    expectTypeOf(collect([id('a'), bySymbol])).toEqualTypeOf<
      Result<readonly [Id, Record<symbol, unknown>], InvalidId | Error>
    >()
    expectTypeOf(collect([byAnyKey].slice())).toEqualTypeOf<
      Result<readonly Record<PropertyKey, unknown>[], Error>
    >()
    expectTypeOf(collect({ id: id('a'), x: bySymbol }, () => 1)).toEqualTypeOf<
      Result<number, InvalidId | Error>
    >()
    expectTypeOf(collect({ x: byAnyKey }, () => 1)).toEqualTypeOf<
      Result<number, Error>
    >()
    expectTypeOf(collect({ x: markedBySymbol }, () => 1)).toEqualTypeOf<
      Result<number, InvalidId>
    >()
    expectTypeOf(collect({ x: markedByAnyKey }, () => 1)).toEqualTypeOf<
      Result<number, InvalidId>
    >()
  })

  it('a part with Failure arms and a plain arm that may hold an Error keeps its errors next to Error', () => {
    expectTypeOf(collect({ x: resultOrMessage })).toEqualTypeOf<
      Result<
        { readonly x: Id | { message: string } },
        InvalidId | InvalidCount | Error
      >
    >()
    expectTypeOf(collect([resultOrMessage])).toEqualTypeOf<
      Result<
        readonly [Id | { message: string }],
        InvalidId | InvalidCount | Error
      >
    >()
  })

  it('an all-optional member, and one a plain Error fits, add Error to the error type', () => {
    expectTypeOf(collect({ id: id('a'), o: allOptional })).toEqualTypeOf<
      Result<
        { readonly id: Id; readonly o: { nick?: string } },
        InvalidId | Error
      >
    >()
    expectTypeOf(collect({ id: id('a'), o: messageOnly })).toEqualTypeOf<
      Result<
        { readonly id: Id; readonly o: { message: string } },
        InvalidId | Error
      >
    >()
  })

  it('a branded tuple reads as an object type with its positions mapped, not as a tuple', () => {
    const r = collect(brandedPair)
    if (isFailure(r)) return
    expectTypeOf(r[0]).toEqualTypeOf<Id>()
    expectTypeOf(r[1]).toEqualTypeOf<Count>()
    expectTypeOf(r).not.toEqualTypeOf<readonly [Id, Count]>()
  })

  it('accepts a Record that is generic in its keys', () => {
    const ids = <K extends string>(parts: Record<K, Result<Id, InvalidId>>) =>
      collect(parts)
    expectTypeOf(ids({ a: id('a') })).toEqualTypeOf<
      Result<{ readonly a: Id }, InvalidId>
    >()
  })

  it('a declared member does not resolve in code generic in the keys', () => {
    type IdResult = Result<Id, InvalidId>
    const intersected = <K extends string>(
      r: Record<K, IdResult> & { id: IdResult },
    ) =>
      collect(r, (x) => {
        // @ts-expect-error - Collected of an unresolved type has no `id`
        void x.id
        return 0
      })
    const inKeys = <K extends string>(r: Record<K | 'id', IdResult>) =>
      collect(r, (x) => {
        // @ts-expect-error - nor here
        void x.id
        return 0
      })
    const guarded = <P extends Parts & { id: IdResult } & PartsGuard<P>>(
      r: P,
    ) =>
      collect(r, (x) => {
        // @ts-expect-error - nor with the guard a generic function repeats
        void x.id
        return 0
      })
    void [intersected, inKeys, guarded]
  })

  it('a constraint on the object branch of Parts reads that member in generic code', () => {
    type IdResult = Result<Id, InvalidId>
    const read = <
      P extends Exclude<Parts, readonly unknown[]> & {
        id: IdResult
      } & PartsGuard<P>,
    >(
      r: P,
    ) => collect(r, (x): Id => x.id)
    expectTypeOf(read({ id: id('a') })).toEqualTypeOf<IdResult>()
    const intersected = <K extends string>(
      r: Record<K, IdResult> & { id: IdResult },
    ) => read(r)
    const inKeys = <K extends string>(r: Record<K | 'id', IdResult>) => read(r)
    void [intersected, inKeys]
  })

  it('that constraint refuses a list, a symbol-keyed or __proto__ Result and a Promise part', () => {
    type IdResult = Result<Id, InvalidId>
    const read = <
      P extends Exclude<Parts, readonly unknown[]> & {
        id: IdResult
      } & PartsGuard<P>,
    >(
      r: P,
    ) => collect(r, (x): Id => x.id)
    const key: unique symbol = Symbol('part')
    // @ts-expect-error - a list, whose extra id would not be read
    void read(listWithId)
    // @ts-expect-error - a tuple with an extra id
    void read(tupleWithId)
    // @ts-expect-error - a symbol-keyed Result would not be read
    void read({ id: id('a'), [key]: count(1) })
    // @ts-expect-error - a literal's __proto__ is not a member
    void read({ id: id('a'), __proto__: count(1) })
    // @ts-expect-error - the guard refuses a Promise part
    void read({ id: id('a'), saved: pending })
  })

  it('a cast in the build reads that member too, right only when the parts are no list', () => {
    type IdResult = Result<Id, InvalidId>
    const cast = <K extends string>(r: Record<K | 'id', IdResult>) =>
      collect(r, (x) => (x as { readonly id: Id }).id)
    const castIntersected = <K extends string>(
      r: Record<K, IdResult> & { id: IdResult },
    ) => collect(r, (x) => (x as { readonly id: Id }).id)
    const castGuarded = <P extends Parts & { id: IdResult } & PartsGuard<P>>(
      r: P,
    ) => collect(r, (x) => (x as { readonly id: Id }).id)
    const parts = { id: id('a') }
    expectTypeOf(cast(parts)).toEqualTypeOf<IdResult>()
    expectTypeOf(castIntersected(parts)).toEqualTypeOf<IdResult>()
    expectTypeOf(castGuarded(parts)).toEqualTypeOf<IdResult>()
  })

  it('a generic function that does not repeat the guard judges no parts', () => {
    const open = <P extends Parts>(parts: P) => collect(parts)
    void open({ p: pending })
    const guarded = <P extends Parts & CollectGuard<P>>(parts: P) =>
      collect(parts)
    // @ts-expect-error - a Promise part
    void guarded({ p: pending })
  })

  it('an any part makes the whole result any', () => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- the case under test
    const r = collect({ id: id('a'), loose })
    expectTypeOf(r).toBeAny()
  })
})

describe('collect with a build step', () => {
  class Door {
    constructor(
      readonly n: Count,
      readonly id: Id,
    ) {}
  }

  it('types the build parameter from the parts: a swapped constructor argument does not compile', () => {
    const ok = collect(
      { id: id('a'), n: count(1) },
      ({ id, n }) => new Door(n, id),
    )
    expectTypeOf(ok).toEqualTypeOf<Result<Door, InvalidId | InvalidCount>>()
    const swapped = collect(
      { id: id('a'), n: count(1) },
      // @ts-expect-error - Id is not a Count
      ({ id, n }) => new Door(id, n),
    )
    void swapped
    collect({ id: id('a'), n: count(1) }, (parts) => {
      expectTypeOf(parts).toEqualTypeOf<{
        readonly id: Id
        readonly n: Count
      }>()
      return 0
    })
  })

  it('code generic in a part type does not resolve collect with a build: Failed stays unresolved', () => {
    function lens<V>(rs: Result<V, InvalidId>[]): Result<number, InvalidId> {
      // @ts-expect-error - Failed<Result<V, InvalidId>[]> is not assignable to InvalidId
      return collect(rs, (xs) => xs.length)
    }
    void lens
  })

  it('a build that returns any makes the whole result any', () => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return -- the case under test: an any result
    const r = collect({ id: id('a') }, () => loose)
    expectTypeOf(r).toBeAny()
  })

  it('a build that returns a Result adds its error to the union, like andThen', () => {
    const r = collect(
      { id: id('a'), n: count(1) },
      ({ id, n }): Result<Door, InvalidName> =>
        n > 0 ? success(new Door(n, id)) : failure(new InvalidName('x')),
    )
    expectTypeOf(r).toEqualTypeOf<
      Result<Door, InvalidId | InvalidCount | InvalidName>
    >()
  })

  it('a build whose return type may hold an Error adds Error, as a plain part does', () => {
    // With a successful part, the RangeError comes back: Error is its arm.
    const wide = collect({ n: count(1) }, (): object => new RangeError())
    expectTypeOf(wide).toEqualTypeOf<Result<object, InvalidCount | Error>>()
    if (isFailure(wide)) {
      // @ts-expect-error - Error has no kind: the type no longer claims every Failure is an InvalidCount
      void wide.kind
    }
    expectTypeOf(
      collect({ n: count(1) }, (): unknown => new RangeError()),
    ).toEqualTypeOf<Result<unknown, InvalidCount | Error>>()
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the case under test
    expectTypeOf(collect({ n: count(1) }, (): {} => 1)).toEqualTypeOf<
      // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the case under test
      Result<{}, InvalidCount | Error>
    >()
    expectTypeOf(
      collect({ n: count(1) }, (): object | null => null),
    ).toEqualTypeOf<Result<object | null, InvalidCount | Error>>()
    expectTypeOf(
      collect({ id: id('a') }, ({ id }) => Object.fromEntries([['a', id]])),
    ).toEqualTypeOf<Result<{ [k: string]: Id }, InvalidId | Error>>()
    expectTypeOf(
      collect({ n: count(1) }, (): { [key: symbol]: unknown } => ({})),
    ).toEqualTypeOf<Result<{ [key: symbol]: unknown }, InvalidCount | Error>>()
    // A class gets the same structural tests as any object type.
    class Message {
      message = 'x'
    }
    class Optional {
      note?: string
    }
    expectTypeOf(collect({ n: count(1) }, () => new Message())).toEqualTypeOf<
      Result<Message, InvalidCount | Error>
    >()
    expectTypeOf(collect({ n: count(1) }, () => new Optional())).toEqualTypeOf<
      Result<Optional, InvalidCount | Error>
    >()
  })

  it('a build whose return type neither the empty object nor a plain Error fits adds nothing', () => {
    expectTypeOf(
      collect({ id: id('a'), n: count(1) }, ({ id, n }) => new Door(n, id)),
    ).toEqualTypeOf<Result<Door, InvalidId | InvalidCount>>()
    expectTypeOf(collect({ n: count(1) }, ({ n }) => [n])).toEqualTypeOf<
      Result<Count[], InvalidCount>
    >()
    expectTypeOf(
      collect({ n: count(1) }, ({ n }) => new Map([['a', n]])),
    ).toEqualTypeOf<Result<Map<string, Count>, InvalidCount>>()
    expectTypeOf(collect({ n: count(1) }, () => undefined)).toEqualTypeOf<
      Result<undefined, InvalidCount>
    >()
  })

  it('a build typed with its Failure union keeps that union; a narrow value arm adds no Error, a wide plain one adds Error', () => {
    expectTypeOf(
      collect({ id: id('a'), n: count(1) }, ({ id, n }): Door | InvalidName =>
        n > 0 ? new Door(n, id) : new InvalidName('x'),
      ),
    ).toEqualTypeOf<Result<Door, InvalidId | InvalidCount | InvalidName>>()
    expectTypeOf(
      collect({ id: id('a'), n: count(1) }, ({ id, n }) =>
        n > 0 ? new Door(n, id) : failure(new InvalidName('x')),
      ),
    ).toEqualTypeOf<Result<Door, InvalidId | InvalidCount | InvalidName>>()
    // A wide value type under a Result annotation: the build vouches for it.
    expectTypeOf(
      collect({ n: count(1) }, (): Result<object, InvalidName> => ({})),
    ).toEqualTypeOf<Result<object, InvalidCount | InvalidName>>()
    // A wide plain arm next to a marked Failure keeps its Error.
    expectTypeOf(
      collect(
        { n: count(1) },
        (): object | Failure<never, InvalidName> => ({}),
      ),
    ).toEqualTypeOf<Result<object, InvalidCount | InvalidName | Error>>()
    // A raw union with a wide plain arm keeps its Error.
    expectTypeOf(
      collect(
        { n: count(1) },
        (): Record<string, Id> | InvalidName => new InvalidName('x'),
      ),
    ).toEqualTypeOf<
      Result<Record<string, Id>, InvalidCount | InvalidName | Error>
    >()
  })

  it('a Result return type drops the Error of a wide value arm, keeps an Error it declares, and is not checked', () => {
    expectTypeOf(
      collect({ n: count(1) }, (): Result<object, Error> => ({})),
    ).toEqualTypeOf<Result<object, InvalidCount | Error>>()
    // The annotation is the build's promise: with a successful part this
    // returns the RangeError, typed as a Success of object.
    expectTypeOf(
      collect({ n: count(1) }, (): Result<object, never> => new RangeError()),
    ).toEqualTypeOf<Result<object, InvalidCount>>()
  })

  it('a build typed void, or as an object type only an Error subclass fits, adds nothing, and can hide one (known limit)', () => {
    class Hidden extends Error {
      readonly id = 1
    }
    expectTypeOf(
      collect({ n: count(1) }, (): { id: number } => new Hidden()),
    ).toEqualTypeOf<Result<{ id: number }, InvalidCount>>()
    expectTypeOf(collect({ n: count(1) }, (): void => {})).toEqualTypeOf<
      Result<void, InvalidCount>
    >()
  })

  it('a build that returns a bare type parameter defers its error type', () => {
    const pass = <T>(raw: T) => collect({ n: count(1) }, () => raw)
    expectTypeOf(pass(1)).toEqualTypeOf<Result<number, InvalidCount>>()
    expectTypeOf(pass<object>({})).toEqualTypeOf<
      Result<object, InvalidCount | Error>
    >()
  })

  it('types a tuple and a list parameter', () => {
    collect([id('a'), count(1)], ([i, n]) => {
      expectTypeOf(i).toEqualTypeOf<Id>()
      expectTypeOf(n).toEqualTypeOf<Count>()
      return 0
    })
    collect(['a'].map(id), (ids) => {
      expectTypeOf(ids).toEqualTypeOf<readonly Id[]>()
      return 0
    })
  })

  it('refuses a build that returns a Promise', () => {
    // @ts-expect-error - resolve first, then compose with .then()
    collect({ id: id('a') }, async ({ id }) => id)
    // @ts-expect-error - an async function expression is refused as build too
    collect({ id: id('a') }, async function ({ id }) {
      return id
    })
  })

  it('the map step after a collect stays untyped: the gap the build form closes', () => {
    class D {
      constructor(
        readonly n: Count,
        readonly id: Id,
      ) {}
    }
    const parts = collect({ id: id('a'), n: count(1) })
    // `map` infers its callback's parameter from the callback alone, so the
    // swapped arguments compile: the parameter is `any` once destructured.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument -- the case under test
    const swapped = map(({ id, n }) => new D(id, n), parts)
    expectTypeOf(swapped).toEqualTypeOf<Result<D, InvalidId | InvalidCount>>()
    // The early-return form types each member.
    if (!isFailure(parts)) {
      expectTypeOf(parts.id).toEqualTypeOf<Id>()
      expectTypeOf(parts.n).toEqualTypeOf<Count>()
    }
  })
})

describe('attempt', () => {
  it('finds E in the enclosing return annotation, and take types its value', () => {
    const from = (raw: string): Result<Id, InvalidId> =>
      attempt((take) => {
        const found = take(id(raw))
        expectTypeOf(found).toEqualTypeOf<Id>()
        return found
      })
    expectTypeOf(from).returns.toEqualTypeOf<Result<Id, InvalidId>>()
  })

  it('takes several parts under a union annotation', () => {
    class Door {
      constructor(
        readonly n: Count,
        readonly id: Id,
      ) {}
    }
    const from = (raw: string): Result<Door, InvalidId | InvalidCount> =>
      attempt((take) => new Door(take(count(1)), take(id(raw))))
    expectTypeOf(from).returns.toEqualTypeOf<
      Result<Door, InvalidId | InvalidCount>
    >()
    const swapped = (raw: string): Result<Door, InvalidId | InvalidCount> =>
      // @ts-expect-error - Id is not a Count
      attempt((take) => new Door(take(id(raw)), take(count(1))))
    void swapped
  })

  it('takes a nullish Success, and rejects a primitive that is not a Result', () => {
    const from = (): Result<Id | undefined, InvalidId> =>
      attempt((take) => take(maybeId))
    expectTypeOf(from).returns.toEqualTypeOf<
      Result<Id | undefined, InvalidId>
    >()
    attempt<undefined, InvalidId>((take) => take(undefined))
    attempt<number, InvalidId>((take) =>
      // @ts-expect-error - a primitive is not a Result
      take(5),
    )
  })

  it('takes some non-Result parts whatever E says', () => {
    // The constraint admits them, so an Error in one leaves the attempt typed
    // as E although it is outside E.
    const lenient = (): Result<number, InvalidId> =>
      attempt((take) => {
        take(loose)
        take(asDictionary)
        take(numberDictionary)
        take(asBigObject)
        take(asObject)
        take(asEmpty)
        take(asVoid)
        return 1
      })
    const constrained = <P extends object>(
      part: P,
    ): Result<number, InvalidId> =>
      attempt((take) => {
        take(part)
        return 1
      })
    void constrained
    expectTypeOf(lenient).returns.toEqualTypeOf<Result<number, InvalidId>>()
  })

  it('error classes with no members of their own compare structurally, so a memberless pair is accepted', () => {
    class MemberlessA extends Error {}
    attempt<number, MemberlessA>((take) => take(memberlessB))
  })

  it('an E that narrows a member of Error refuses a Result of another error and of Error', () => {
    class NotFound extends Error {
      override readonly name = 'NotFound'
    }
    attempt<number, NotFound>((take) => {
      // @ts-expect-error - InvalidCount does not narrow name to 'NotFound'
      take(count(-1))
      // @ts-expect-error - Error does not narrow name to 'NotFound'
      take(underlyingError)
      return 1
    })
  })

  it('an E whose class inherits members refuses a plain Error Result', () => {
    class DomainError extends Error {
      readonly code: string = 'x'
    }
    class InheritingId extends DomainError {}
    attempt<number, InheritingId>((take) => {
      // @ts-expect-error - Error lacks the inherited code member
      take(underlyingError)
      return 1
    })
  })

  it('error types compare structurally: an Error subclass with no members counts as Error', () => {
    class Plain extends Error {}
    attempt<number, Plain>((take) => take(underlyingError))
  })

  it('a class that adds members to the memberless E is accepted: assignability is one-sided', () => {
    class Memberless extends Error {}
    attempt<number, Memberless>((take) => take(withKind))
  })

  it('takes a Result whose value type is any, whatever its error', () => {
    expectTypeOf<Result<any, InvalidCount>>().toBeAny() // eslint-disable-line @typescript-eslint/no-explicit-any -- the case under test
    attempt<number, InvalidId>((take) => {
      take(anyResult)
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- the case under test: tryCatch(() => JSON.parse(raw))() is any
      take(tryCatch(() => JSON.parse('{'))())
      return 1
    })
  })

  it('rejects a take of a part with no type argument, and take<any> accepts it', () => {
    attempt<number, InvalidId>((take) => {
      // @ts-expect-error - InvalidCount is outside InvalidId
      take(count(-1))
      take<any>(count(-1)) // eslint-disable-line @typescript-eslint/no-explicit-any -- the case under test
      return 1
    })
  })

  it('rejects a take of a part whose error is outside E', () => {
    const from = (raw: string): Result<Id, InvalidId> =>
      attempt((take) => {
        // @ts-expect-error - InvalidCount is outside InvalidId
        take(count(1))
        return take(id(raw))
      })
    void from
  })

  it('with no contextual type E is Error', () => {
    const r = attempt((take) => take(id('a')))
    expectTypeOf(r).toEqualTypeOf<Result<Id, Error>>()
  })

  it('takes E from a take parameter annotated Take<E>, with no other context', () => {
    const r = attempt((take: Take<InvalidId>) => take(id('a')))
    expectTypeOf(r).toEqualTypeOf<Result<Id, InvalidId>>()
  })

  it('takes an explicit E where there is no annotation', () => {
    const r = attempt<Id, InvalidId>((take) => take(id('a')))
    expectTypeOf(r).toEqualTypeOf<Result<Id, InvalidId>>()
  })

  it('a take is the Take of its E, and can be passed on', () => {
    const useIt = (take: Take<InvalidId>): Id => take(id('a'))
    const r: Result<Id, InvalidId> = attempt(useIt)
    void r
  })

  it('under an annotation a return of a failure() in the body is a type error', () => {
    const from = (raw: string): Result<Id, InvalidId> =>
      // @ts-expect-error - a returned Failure is a value of the body; use take(failure(…))
      attempt((take) => {
        if (raw === '') return failure(new InvalidId('empty'))
        return take(id(raw))
      })
    void from
    const leaving = (raw: string): Result<Id, InvalidId> =>
      attempt((take) => {
        if (raw === '') take(failure(new InvalidId('empty')))
        return take(id(raw))
      })
    void leaving
  })

  it('refuses an async function expression, an async arrow and a function* with no return annotation', () => {
    // @ts-expect-error - an async function expression is refused
    attempt(async function (take: Take<InvalidId>) {
      return take(id('a'))
    })
    // @ts-expect-error - an async arrow is refused
    attempt(async (take: Take<InvalidId>) => take(id('a')))
    // @ts-expect-error - a function* with no return annotation is refused
    attempt(function* (take: Take<InvalidId>) {
      yield take(id('a'))
    })
  })

  it('refuses an async body and a generator body, with the diagnostic of its type', () => {
    const asyncBody = async (take: Take<InvalidId>) => take(id('a'))
    const generatorBody = function* (take: Take<InvalidId>) {
      yield take(id('a'))
    }
    const asyncGeneratorBody = async function* (take: Take<InvalidId>) {
      yield take(id('a'))
    }
    // @ts-expect-error - resolve first, then compose with .then()
    attempt(asyncBody)
    // @ts-expect-error - attempt runs its body to completion
    attempt(generatorBody)
    // @ts-expect-error - attempt runs its body to completion
    attempt(asyncGeneratorBody)
    expectTypeOf<
      NotAPromise<ReturnType<typeof asyncBody>>
    >().toEqualTypeOf<'This callback returns a Promise (or thenable) — resolve it first with promise/resultify or call/resultify, then compose with .then()'>()
    expectTypeOf<
      NotAGenerator<ReturnType<typeof generatorBody>>
    >().toEqualTypeOf<'This callback returns a generator — its body would run later, outside this call, so write a plain function'>()
    expectTypeOf<
      NotAGenerator<ReturnType<typeof asyncGeneratorBody>>
    >().toEqualTypeOf<'This callback returns a generator — its body would run later, outside this call, so write a plain function'>()
  })

  it('refuses a body whose return type is a union with a thenable or generator member', () => {
    // @ts-expect-error - a union with a Promise arm is refused
    attempt((take) => (take(id('a')) === 'a' ? 1 : Promise.resolve(2)))
  })

  it('refuses a body that only passes through a part of an unresolved generic type', () => {
    const generic = <X extends Result<string, Error>>(part: X) =>
      // @ts-expect-error - ValueOf<X> cannot be judged
      attempt((take) => take(part))
    void generic
  })

  it('accepts a class that declares only next and Symbol.iterator', () => {
    class NextOnly implements Iterator<number> {
      next(): IteratorResult<number> {
        return { done: true, value: undefined }
      }
      [Symbol.iterator](): NextOnly {
        return this
      }
    }
    attempt(() => new NextOnly())
  })

  it('refuses an iterator that declares next, return, throw and Symbol.iterator, as a generator', () => {
    class Countdown implements Iterator<number, undefined, undefined> {
      next(): IteratorResult<number, undefined> {
        return { done: true, value: undefined }
      }
      return(): IteratorResult<number, undefined> {
        return { done: true, value: undefined }
      }
      throw(): IteratorResult<number, undefined> {
        return { done: true, value: undefined }
      }
      [Symbol.iterator](): Countdown {
        return this
      }
    }
    // @ts-expect-error - structurally a Generator
    attempt(() => new Countdown())
  })

  it('accepts an iterator class whose Symbol.iterator is annotated IterableIterator', () => {
    class Listing implements Iterator<number, undefined, undefined> {
      next(): IteratorResult<number, undefined> {
        return { done: true, value: undefined }
      }
      return(): IteratorResult<number, undefined> {
        return { done: true, value: undefined }
      }
      throw(): IteratorResult<number, undefined> {
        return { done: true, value: undefined }
      }
      [Symbol.iterator](): IterableIterator<number> {
        return this
      }
    }
    attempt(() => new Listing())
  })

  it('refuses a body whose return type is a union with a generator', () => {
    // @ts-expect-error - a union with a generator arm is refused
    attempt((take) => (take(id('a')) === 'a' ? 1 : (function* () {})()))
  })

  it('takes E from as and satisfies', () => {
    /* eslint-disable @typescript-eslint/no-unnecessary-type-assertion -- the case under test: as and satisfies supply E */
    const viaSatisfies = attempt((take) => {
      // @ts-expect-error - InvalidCount is outside the satisfies type's InvalidId
      take(count(1))
      return take(id('a'))
    }) satisfies Result<Id, InvalidId>
    const viaAs = attempt((take) => {
      // @ts-expect-error - InvalidCount is outside the as type's InvalidId
      take(count(1))
      return take(id('a'))
    }) as Result<Id, InvalidId>
    /* eslint-enable @typescript-eslint/no-unnecessary-type-assertion */
    void [viaSatisfies, viaAs]
  })

  it('takes E from a variable annotation and from a parameter type', () => {
    const viaVariable: Result<Id, InvalidId> = attempt((take) => {
      // @ts-expect-error - InvalidCount is outside the variable's InvalidId
      take(count(1))
      return take(id('a'))
    })
    const accepts = (result: Result<Id, InvalidId>): void => void result
    accepts(
      attempt((take) => {
        // @ts-expect-error - InvalidCount is outside the parameter's InvalidId
        take(count(1))
        return take(id('a'))
      }),
    )
    void viaVariable
  })

  it('accepts, in the types, a Promise or a generator given as any, as void or as an iterator: the run-time check refuses them', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the case under test
    attempt<any>(async () => 1)
    attempt(function* (): IterableIterator<number> {
      yield 1
    })
    // eslint-disable-next-line @typescript-eslint/no-misused-promises -- the case under test: an async body typed as returning void
    const widened: (take: Take<Error>) => void = async () => {}
    attempt(widened)
  })

  it('refuses a body typed as a type an Error fits, however it is given: unknown, object, {}', () => {
    // @ts-expect-error - unknown may be an Error
    attempt<unknown>(async () => 1)
    // @ts-expect-error - object may be an Error
    attempt<object>(async () => 1)
    // @ts-expect-error - {} may be an Error
    attempt<{}>(async () => 1) // eslint-disable-line @typescript-eslint/no-empty-object-type -- the case under test
    // @ts-expect-error - object may be an Error, and a generator fits it
    attempt<object>(function* () {
      yield 1
    })
    // @ts-expect-error - a body typed as returning unknown
    attempt((take) => JSON.parse(take(id('a'))) as unknown)
    expectTypeOf<
      AttemptGuard<unknown>
    >().toEqualTypeOf<'This body may return an Error, which attempt cannot tell from its own Failure — take() each part, and return a type no Error fits (not unknown, a dictionary, an all-optional object or { message: string }, but for example a Map or an object with a required member Error lacks), or use collect with a build'>()
    expectTypeOf<AttemptGuard<number>>().toBeUnknown()
  })

  it('refuses a body typed as a dictionary, an all-optional object or a type a plain Error fits, and accepts the ways out', () => {
    // @ts-expect-error - an index-signature type
    attempt((take): Record<string, Id> => ({ a: take(id('a')) }))
    // @ts-expect-error - Object.fromEntries returns one
    attempt((take) => Object.fromEntries([['a', take(id('a'))]]))
    // @ts-expect-error - an all-optional object
    attempt((take): { nick?: Id } => ({ nick: take(id('a')) }))
    // @ts-expect-error - a plain Error has a message
    attempt((take) => ({ message: take(nameOf('a')) }))

    const wrapped = attempt((take) => {
      const byKey: Record<string, Id> = { a: take(id('a')) }
      return { byKey }
    })
    expectTypeOf(wrapped).toEqualTypeOf<
      Result<{ byKey: Record<string, Id> }, Error>
    >()
    const asMap = attempt((take) => new Map([['a', take(id('a'))]]))
    expectTypeOf(asMap).toEqualTypeOf<Result<Map<string, Id>, Error>>()
    expectTypeOf(collect(idsByKey)).toEqualTypeOf<
      Result<{ readonly [x: string]: Id }, InvalidId>
    >()
    // A build may return them, with Error in the error type, or without it
    // when the build vouches for its value by typing its return a Result.
    expectTypeOf(
      collect({ nick: id('a') }, ({ nick }): { nick?: Id } => ({ nick })),
    ).toEqualTypeOf<Result<{ nick?: Id }, InvalidId | Error>>()
    expectTypeOf(
      collect({ id: id('a') }, ({ id }): Record<string, Id> => ({ a: id })),
    ).toEqualTypeOf<Result<Record<string, Id>, InvalidId | Error>>()
    expectTypeOf(
      collect({ m: nameOf('a') }, ({ m }) => ({ message: m })),
    ).toEqualTypeOf<Result<{ message: string }, InvalidName | Error>>()
    expectTypeOf(
      collect({ id: id('a') }, ({ id }): Result<Record<string, Id>, never> => ({
        a: id,
      })),
    ).toEqualTypeOf<Result<Record<string, Id>, InvalidId>>()
  })

  it('refuses a generator function given to tryCatch or to collect as build', () => {
    // @ts-expect-error - its body would run on next(), outside the try
    tryCatch(function* () {
      yield 1
    })
    // @ts-expect-error - a plain function that returns a generator too
    tryCatch(() => [1][Symbol.iterator]() as unknown as Generator<number>)
    // @ts-expect-error - a generator build is refused, as a generator body is
    collect({ n: count(1) }, function* ({ n }) {
      yield n
    })
    // @ts-expect-error - an async generator build too
    collect({ n: count(1) }, async function* ({ n }) {
      yield n
    })
  })

  it('refuses a build that only returns an Error, and accepts one that always throws', () => {
    // @ts-expect-error - a Success can never be an Error
    collect({ n: count(1) }, () => new InvalidName('x'))
    // @ts-expect-error - also when it is a Failure
    collect({ n: count(1) }, () => failure(new InvalidName('x')))
    expectTypeOf(
      collect({ n: count(1) }, (): never => {
        throw new InvalidName('x')
      }),
    ).toEqualTypeOf<Result<never, InvalidCount>>()
  })

  it('accepts a body that returns a plain array, an iterator that does not declare the full generator protocol, or an any', () => {
    const arr = attempt((take) => [take(id('a'))])
    expectTypeOf(arr).toEqualTypeOf<Result<Id[], Error>>()
    const values = attempt(() => [1, 2].values())
    expectTypeOf(values).toEqualTypeOf<
      Result<ReturnType<number[]['values']>, Error>
    >()
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return -- the case under test: an any result
    const loosely = attempt((take) => JSON.parse(take(id('a'))))
    expectTypeOf(loosely).toBeAny()
  })

  it('refuses a body that returns a Result, with or without type arguments: take() it instead', () => {
    // @ts-expect-error - the body's value may be an Error
    attempt<Result<Id, InvalidName>, InvalidId>((take) =>
      take(id('a')) === 'a'
        ? failure(new InvalidName('x'))
        : success(take(id('b'))),
    )
    const viaTake = attempt<Id, InvalidId | InvalidName>((take) =>
      take(id('a')) === 'a'
        ? take(failure(new InvalidName('x')))
        : take(id('b')),
    )
    expectTypeOf(viaTake).toEqualTypeOf<Result<Id, InvalidId | InvalidName>>()
  })

  it('under an annotation whose value type admits an Error, a returned Failure is refused', () => {
    const from = (raw: string): Result<unknown, InvalidId> =>
      // @ts-expect-error - the body returns an Error
      attempt((take) => {
        take(id(raw))
        return failure(new InvalidName('x'))
      })
    void from
  })

  it('a generic function over attempt repeats its constraint, AttemptGuard', () => {
    const wrap = <T extends AttemptGuard<T>>(body: (take: Take<Error>) => T) =>
      attempt(body)
    expectTypeOf(wrap((take) => take(id('a')))).toEqualTypeOf<
      Result<Id, Error>
    >()
  })

  it('refuses a body that returns a bare type parameter, which tryCatch and build accept', () => {
    const pass = <T>(raw: T) => {
      // @ts-expect-error - an unresolved T cannot be judged
      attempt(() => raw)
      return [tryCatch(() => raw)(), collect({ n: count(1) }, () => raw)]
    }
    void pass
  })

  it('take works inside a list map and a Maybe map callback', () => {
    const ids = (raws: string[]): Result<Id[], InvalidId> =>
      attempt((take) => raws.map((raw) => take(id(raw))))
    expectTypeOf(ids).returns.toEqualTypeOf<Result<Id[], InvalidId>>()
    const opt = (raw: string | undefined): Result<Id | undefined, InvalidId> =>
      attempt((take) => mapMaybe((r: string) => take(id(r)), raw))
    expectTypeOf(opt).returns.toEqualTypeOf<Result<Id | undefined, InvalidId>>()
  })
})
