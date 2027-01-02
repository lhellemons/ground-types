import { describe, expectTypeOf, it } from 'vitest'
import { Fn } from './box.js'
import type { NotAsync, TakesOneArgument } from './box.js'
import * as free from './index.js'
import type { Fn as FnIndex, Mapper } from './index.js'
import { catchOnly, tryCatch } from '../result/index.js'
import type { Result } from '../result/index.js'

/**
 * Pins the Fn Box surface declared in `./box.ts` — any-arity subjects, the
 * two chaining directions and their gate, the tryCatch lift, the negative
 * cases the gates exist for, and the merged name's two meanings (see
 * docs/adr/0005-box-classes.md). The assertions come from the typechecked
 * prototypes on `prototype/fn-call-box-surface` (#45) and
 * `prototype/result-box-surface` (#44, the tryCatch addendum).
 */

interface User {
  name: string
}
declare const IdTag: unique symbol
type Id = string & { readonly [IdTag]: true }

declare const getName: (user: User) => string
declare const upper: (s: string) => string
declare const findUser: (id: Id) => User
declare const parseId: (s: string) => Id
declare const add: (a: number, b: number) => number
declare const parseCount: (s: string) => number
declare const fetchCount: (s: string) => Promise<number>

declare class HandledError extends Error {
  readonly kind: 'handled'
}
declare class RefusedError extends Error {
  readonly kind: 'refused'
}

describe('pipe: appends left to right, any arity', () => {
  it('the headline chain', () => {
    expectTypeOf(
      Fn.from(getName).pipe(upper).apply({ name: 'a' }),
    ).toEqualTypeOf<string>()
  })

  it('an n-ary subject survives pipe — only the return is transformed', () => {
    expectTypeOf(Fn.from(add).pipe(String).apply(1, 2)).toEqualTypeOf<string>()
  })

  it('multi-step pipe reads in data order', () => {
    expectTypeOf(
      Fn.from(findUser)
        .pipe(getName, upper)
        .apply('x' as Id),
    ).toEqualTypeOf<string>()
  })

  it('the ladder is typed to ten steps, like fn/pipe', () => {
    expectTypeOf(
      Fn.from(upper)
        .pipe(
          upper,
          upper,
          upper,
          upper,
          upper,
          upper,
          upper,
          upper,
          upper,
          upper,
        )
        .apply('x'),
    ).toEqualTypeOf<string>()
  })
})

describe('compose: prepends right to left, one-argument subjects only', () => {
  it('the prepended step runs first', () => {
    expectTypeOf(
      Fn.from(getName)
        .compose(findUser)
        .apply('x' as Id),
    ).toEqualTypeOf<string>()
  })

  it("n-ary compose keeps compose's direction — the last step runs first", () => {
    expectTypeOf(
      Fn.from(getName).compose(findUser, parseId).apply('x'),
    ).toEqualTypeOf<string>()
  })

  it('a chain may mix directions — the accepted cost of keeping both verbs', () => {
    expectTypeOf(
      Fn.from(getName)
        .compose(findUser)
        .pipe(upper)
        .apply('x' as Id),
    ).toEqualTypeOf<string>()
  })

  it('.fn hands back the reusable Mapper compose would have built', () => {
    expectTypeOf(Fn.from(getName).compose(findUser).fn).toEqualTypeOf<
      Mapper<Id, string>
    >()
  })

  it('the ladder is typed to ten steps, like fn/compose', () => {
    expectTypeOf(
      Fn.from(upper)
        .compose(
          upper,
          upper,
          upper,
          upper,
          upper,
          upper,
          upper,
          upper,
          upper,
          upper,
        )
        .apply('x'),
    ).toEqualTypeOf<string>()
  })
})

describe('the clause-1 statics', () => {
  it('identity is a way in — the one static whose arity diverges from its free function', () => {
    expectTypeOf(Fn.identity<User>().apply({ name: 'a' })).toEqualTypeOf<User>()
  })

  it('constant boxes an argument-ignoring function', () => {
    expectTypeOf(Fn.constant(0).apply()).toEqualTypeOf<number>()
  })
})

describe('tryCatch: the synchronous lift, as a chaining member (#44)', () => {
  it('the zero-arg lift pins E = Error, like the handler-less functional form', () => {
    const lifted = Fn.from(parseCount).tryCatch()
    expectTypeOf(lifted.unbox()).toEqualTypeOf<
      (s: string) => Result<number, Error>
    >()
    expectTypeOf(lifted.apply('7')).toEqualTypeOf<Result<number, Error>>()
  })

  it("a handler translates — E is the handler's, and it may recover", () => {
    const handled = Fn.from(parseCount).tryCatch(() => new HandledError())
    expectTypeOf(handled.apply('7')).toEqualTypeOf<
      Result<number, HandledError>
    >()
  })

  it('an Error the subject returns joins the error type, at parity', () => {
    const mayReturnOne = null as unknown as (s: string) => number | RefusedError
    const parse = null as unknown as (s: string) => Result<number, RefusedError>
    const handler = (): HandledError => new HandledError()
    const lifted = Fn.from(mayReturnOne).tryCatch(handler)
    expectTypeOf(lifted.apply('7')).toEqualTypeOf<
      Result<number | RefusedError, HandledError | RefusedError>
    >()
    expectTypeOf(lifted.unbox()).toEqualTypeOf(tryCatch(mayReturnOne, handler))
    expectTypeOf(Fn.from(parse).tryCatch(handler).unbox()).toEqualTypeOf(
      tryCatch(parse, handler),
    )
  })

  it('the lift chains — it is a clause-2 member, not a terminal', () => {
    expectTypeOf(
      Fn.from(parseCount)
        .pipe((n) => n + 1)
        .tryCatch()
        .apply('7'),
    ).toEqualTypeOf<Result<number, Error>>()
  })
})

describe('terminals', () => {
  it('unbox() and the fold overload', () => {
    expectTypeOf(Fn.from(getName).unbox()).toEqualTypeOf<
      (user: User) => string
    >()
    expectTypeOf(
      Fn.from(getName).unbox((f) => f.length),
    ).toEqualTypeOf<number>()
  })
})

describe('what must not compile', () => {
  it("compose rejects an n-ary subject, by TakesOneArgument's message", () => {
    // @ts-expect-error — prepending replaces the whole parameter list
    Fn.from(add).compose(parseId)
  })

  it("apply is pinned to the subject's parameter list", () => {
    // @ts-expect-error — add takes two arguments
    Fn.from(add).apply(1)
  })

  it("pipe's step must fit the subject's return type", () => {
    // @ts-expect-error — findUser takes an Id, not getName's string
    Fn.from(getName).pipe(findUser)
  })

  it("compose's step must produce the subject's input", () => {
    // @ts-expect-error — upper produces a string, not getName's User
    Fn.from(getName).compose(upper)
  })

  it('an async subject cannot be tryCatch-ed — NotAsync gates the lift', () => {
    // @ts-expect-error — use Call's resultify: the asynchronous twin
    Fn.from(fetchCount).tryCatch()
  })

  it('the private constructor closes direct construction', () => {
    // @ts-expect-error — instances come only from the static factories
    void new Fn()
  })

  it('unbox(undefined) is an argument, not a zero-arg call (ADR 0003)', () => {
    // @ts-expect-error — undefined is not a folding callback
    Fn.from(getName).unbox(undefined)
  })
})

describe('parity with the free functions', () => {
  const mayBeEmpty = (s: string): string | undefined => s || undefined

  it('the ways in hold what their counterparts return', () => {
    expectTypeOf(Fn.from(add).unbox()).toEqualTypeOf(add)
    expectTypeOf(Fn.constant('x').unbox()).toEqualTypeOf(free.constant('x'))
    expectTypeOf(Fn.identity<User>().unbox()).toEqualTypeOf<
      typeof free.identity<User>
    >()
  })

  it('compose holds what fn/compose builds with the subject first', () => {
    expectTypeOf(
      Fn.from(getName).compose(findUser, parseId).unbox(),
    ).toEqualTypeOf(free.compose(getName, findUser, parseId))
  })

  it('pipe returns what fn/pipe returns for the subject applied', () => {
    expectTypeOf(
      Fn.from(findUser)
        .pipe(getName, mayBeEmpty)
        .apply('x' as Id),
    ).toEqualTypeOf(free.pipe(findUser('x' as Id), getName, mayBeEmpty))
  })

  it('tryCatch holds what result/tryCatch returns, with and without a handler', () => {
    const handler = (): HandledError => new HandledError()
    expectTypeOf(Fn.from(parseCount).tryCatch().unbox()).toEqualTypeOf(
      tryCatch(parseCount),
    )
    expectTypeOf(Fn.from(parseCount).tryCatch(handler).unbox()).toEqualTypeOf(
      tryCatch(parseCount, handler),
    )
    expectTypeOf(
      Fn.from(parseCount).tryCatch(catchOnly(HandledError)).unbox(),
    ).toEqualTypeOf(tryCatch(parseCount, [HandledError]))
  })

  it('.fn is what unbox() hands back, and the fold receives it', () => {
    expectTypeOf(Fn.from(add).fn).toEqualTypeOf(add)
    Fn.from(add).unbox((f) => {
      expectTypeOf(f).toEqualTypeOf(add)
    })
  })
})

describe('the documented limits of the gates', () => {
  it('compose takes any subject one argument can call', () => {
    const optional = (n?: number) => n
    const trailing = (n: number, radix?: number) => n.toString(radix)
    const rest = (...ns: number[]) => ns.length
    expectTypeOf(
      Fn.from(optional).compose(parseCount).apply('7'),
    ).toEqualTypeOf<number | undefined>()
    expectTypeOf(
      Fn.from(trailing).compose(parseCount).apply('7'),
    ).toEqualTypeOf<string>()
    expectTypeOf(
      Fn.from(rest).compose(parseCount).apply('7'),
    ).toEqualTypeOf<number>()
  })

  it('compose refuses a subject that takes nothing', () => {
    const nullary = () => 0
    // @ts-expect-error — the step's return would be discarded
    Fn.from(nullary).compose(parseCount)
    // @ts-expect-error — nor one that returns undefined
    Fn.from(nullary).compose(() => undefined)
    // @ts-expect-error — nor one that returns nothing at all, by the gate alone
    Fn.from(nullary).compose(null as unknown as (s: string) => never)
    // @ts-expect-error — the same for a subject that needs two arguments
    Fn.from(add).compose(null as unknown as (s: string) => never)
  })

  it("a step that returns the gate's own message does not open it", () => {
    const step = null as unknown as (s: string) => TakesOneArgument<typeof add>
    // @ts-expect-error — add still takes two arguments
    Fn.from(add).compose(step)
  })

  it('a union of functions takes what every member accepts', () => {
    const disjoint = null as unknown as
      ((s: string) => string) | ((n: number) => string)
    const overlapping = null as unknown as
      ((s: string) => string) | ((x: string | number) => number)
    // @ts-expect-error — the function held may be the number one
    Fn.from(disjoint).apply('foo')
    // @ts-expect-error — the function held may be the string one
    Fn.from(disjoint).apply(1)
    // @ts-expect-error — nor can a step produce its input
    Fn.from(disjoint).compose(parseCount)
    expectTypeOf(Fn.from(overlapping).apply('foo')).toEqualTypeOf<
      string | number
    >()
    // @ts-expect-error — only one member takes a number
    Fn.from(overlapping).apply(1)
    Fn.from(disjoint)
      .pipe(upper)
      .tryCatch()
      // @ts-expect-error — a chain keeps the parameter list it started with
      .apply('foo')
  })

  it('a union whose lists differ in length cannot be applied', () => {
    const mixed = null as unknown as
      ((a: string) => string) | ((a: string, b: number) => string)
    // @ts-expect-error — stricter than a direct call, which takes ('a', 1)
    Fn.from(mixed).apply('a', 1)
    // @ts-expect-error — one member needs its second argument
    Fn.from(mixed).apply('a')
  })

  it('an optional parameter counts towards that length', () => {
    const f = null as unknown as
      ((s: string, radix?: number) => 1) | ((s: string) => 2)
    // @ts-expect-error — the members declare lists of different lengths
    Fn.from(f).apply('x')
    // @ts-expect-error — nor can a step produce its input
    Fn.from(f).compose(upper)
  })

  it('a union member that takes any does not widen the others', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the case
    const f = null as unknown as ((x: any) => 1) | ((x: string) => 2)
    Fn.from(f).compose(upper).apply('a')
    // @ts-expect-error — one member takes a string
    Fn.from(f).compose((_: string) => 123)
    // @ts-expect-error — nor applied
    Fn.from(f).apply(123)
  })

  it('a required last parameter is the one argument', () => {
    const last = (...xs: [...string[], number]) => xs.at(-1)
    Fn.from(last).apply('a', 'b', 1)
    Fn.from(last).compose(parseCount).apply('7')
    // @ts-expect-error — the last argument is a number
    Fn.from(last).compose(upper)
  })

  it('from takes a function whose this is undefined', () => {
    const f = function (this: undefined, x: number) {
      return x
    }
    expectTypeOf(Fn.from(f).apply(1)).toEqualTypeOf<number>()
  })

  it('of an overloaded function it sees the last overload only', () => {
    const overloaded = null as unknown as {
      (a: 'special'): 1
      (a: string): 2
    }
    // Returns 1 at run time: the call selects the first overload.
    expectTypeOf(Fn.from(overloaded).apply('special')).toEqualTypeOf<2>()
    expectTypeOf(
      Fn.from((_: void) => overloaded('special')).apply(),
    ).toEqualTypeOf<1>()
  })

  it('from refuses a function that declares the this it needs', () => {
    class Owner {
      suffix = '!'
      read(this: Owner, s: string): string {
        return s + this.suffix
      }
      undeclared(s: string): string {
        return s + this.suffix
      }
    }
    const owner = new Owner()
    // eslint-disable-next-line @typescript-eslint/unbound-method -- the case
    const { read } = owner
    // @ts-expect-error — the Box calls it without its receiver
    Fn.from(read)
    expectTypeOf(
      Fn.from(owner.read.bind(owner)).apply('a'),
    ).toEqualTypeOf<string>()
    // Compiles, and fails when applied: the types do not show its receiver.
    // eslint-disable-next-line @typescript-eslint/unbound-method -- the point
    Fn.from(owner.undeclared)
    Fn.from(function (this: void, s: string) {
      return s
    }).apply('a')
  })

  it('tryCatch takes no list of error classes, and no explicit undefined', () => {
    // @ts-expect-error — pass catchOnly(HandledError)
    Fn.from(parseCount).tryCatch([HandledError])
    // @ts-expect-error — leave the handler out instead
    Fn.from(parseCount).tryCatch(undefined)
  })

  it('tryCatch refuses a generator function, as the free one does', () => {
    const numbers = function* (): Generator<number> {
      yield 1
    }
    // @ts-expect-error — NotAGenerator: its body would run after the lift
    Fn.from(numbers).tryCatch()
    // @ts-expect-error — with a handler too
    Fn.from(numbers).tryCatch(() => new HandledError())
    // @ts-expect-error — NotAGenerator refuses it here as well
    tryCatch(numbers)
  })
})

describe('the worded gates, pinned by message string', () => {
  it('TakesOneArgument passes a subject one argument can call', () => {
    expectTypeOf<TakesOneArgument<typeof upper>>().toEqualTypeOf<unknown>()
    expectTypeOf<
      TakesOneArgument<(n: number, radix?: number) => string>
    >().toEqualTypeOf<unknown>()
  })

  it('TakesOneArgument is the worded rejection for any other subject', () => {
    expectTypeOf<
      TakesOneArgument<typeof add>
    >().toEqualTypeOf<'compose prepends a step, whose return is the only argument the held function gets — this function requires more than one; use .pipe to transform its return instead'>()
    expectTypeOf<
      TakesOneArgument<() => number>
    >().toEqualTypeOf<'compose prepends a step, whose return is the only argument the held function gets — this function takes no argument, so it would be discarded'>()
    expectTypeOf<
      TakesOneArgument<(() => number) | ((s: string) => number)>
    >().toEqualTypeOf<'compose prepends a step, whose return is the only argument the held function gets — the functions in this union share no parameter list; pick one before boxing it'>()
  })

  it('NotAsync passes a synchronous subject through', () => {
    expectTypeOf<NotAsync<typeof parseCount>>().toEqualTypeOf<unknown>()
  })

  it('NotAsync is the worded rejection for an async subject', () => {
    expectTypeOf<
      NotAsync<typeof fetchCount>
    >().toEqualTypeOf<'This function returns a Promise (or thenable) — tryCatch is the synchronous lift; use call/resultify or promise/resultify instead'>()
  })
})

describe('the merged name', () => {
  it('the type meaning is the module type — decision 5 degrades usefully here', () => {
    // `Fn` as an annotation is NOT an error: it resolves to the function
    // type from /fn, which is the type you wanted.
    const asType: Fn<string, [number]> = (n: number) => String(n)
    expectTypeOf(asType).toEqualTypeOf<FnIndex<string, [number]>>()
  })

  it('the alias restates the defaults: bare Fn resolves', () => {
    expectTypeOf<Fn>().toEqualTypeOf<FnIndex>()
  })
})
