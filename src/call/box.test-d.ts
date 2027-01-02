import { describe, expectTypeOf, it } from 'vitest'
import { Call } from './box.js'
import { Fn } from '../fn/box.js'
import type { NotAbortable } from './box.js'
import * as free from './index.js'
import type { AbortableCall, AsyncCall, Call as CallIndex } from './index.js'
import { fail as rejected } from '../promise/index.js'
import type { AbortablePromise } from '../promise/index.js'
import type { Result } from '../result/index.js'

/**
 * Pins the Call Box surface declared in `./box.ts` — the two lifts and
 * their one legal order, the hard stop at the async API, the sanctioned
 * Fn crossing, and the merged name's two meanings (see
 * docs/adr/0005-box-classes.md). The assertions come from the typechecked
 * prototype on `prototype/fn-call-box-surface` (#45).
 */

interface User {
  name: string
}
declare const IdTag: unique symbol
type Id = string & { readonly [IdTag]: true }

declare const getName: (user: User) => string
declare const parseId: (s: string) => Id
declare const fetchUser: (id: Id) => Promise<User>
declare const lookup: (id: Id) => User
declare const mayBeSync: CallIndex<User, Id>
declare const fail: (reason: unknown) => Result<User, TypeError>
declare class HandledError extends Error {
  readonly kind: 'handled'
}

describe('the lifts, in their one legal order', () => {
  it('lift to a Result first, then wrap for a handle', () => {
    expectTypeOf(
      Call.from(fetchUser)
        .resultify(fail)
        .abortable()
        .invoke('x' as Id),
    ).toEqualTypeOf<AbortablePromise<Result<User, TypeError>>>()
  })

  it('abortable alone', () => {
    expectTypeOf(
      Call.from(fetchUser)
        .abortable()
        .invoke('x' as Id),
    ).toEqualTypeOf<AbortablePromise<User>>()
  })

  it('resultify alone — an AsyncCall, plain promise, no handle', () => {
    expectTypeOf(
      Call.from(fetchUser)
        .resultify(fail)
        .invoke('x' as Id),
    ).toEqualTypeOf<Promise<Result<User, TypeError>>>()
  })

  it('a synchronous Call is boxed and lifted just the same', () => {
    expectTypeOf(
      Call.from(lookup)
        .resultify(fail)
        .invoke('x' as Id),
    ).toEqualTypeOf<Promise<Result<User, TypeError>>>()
  })

  it('the canonical free-to-settle-either-way Call collapses to its output', () => {
    expectTypeOf(
      Call.from(mayBeSync)
        .resultify(fail)
        .invoke('x' as Id),
    ).toEqualTypeOf<Promise<Result<User, TypeError>>>()
  })
})

describe('terminals and the hard stop', () => {
  it('.call hands the lifted Call back — the Box layer stops at Call', () => {
    expectTypeOf(
      Call.from(fetchUser).resultify(fail).abortable().call,
    ).toEqualTypeOf<AbortableCall<Result<User, TypeError>, Id>>()
  })

  it('unbox() and the fold overload', () => {
    expectTypeOf(Call.from(lookup).unbox()).toEqualTypeOf<(id: Id) => User>()
    expectTypeOf(
      Call.from(lookup).unbox((c) => c.length),
    ).toEqualTypeOf<number>()
  })
})

describe('the Fn overlap, sanctioned as the crossing', () => {
  it('every Call is a function: adapt the input as an Fn, re-enter as a Call', () => {
    const adapted = Fn.from(lookup).compose(parseId).fn
    expectTypeOf(Call.from(adapted).resultify(fail).invoke('x')).toEqualTypeOf<
      Promise<Result<User, TypeError>>
    >()
  })

  it('and every Mapper is a Call', () => {
    expectTypeOf(
      Call.from(getName).invoke({ name: 'a' }),
    ).toEqualTypeOf<string>()
  })
})

describe('what must not compile', () => {
  it("the abort-discarding order is closed, by NotAbortable's message", () => {
    // @ts-expect-error — resultify would discard the abort handle
    Call.from(fetchUser).abortable().resultify(fail)
  })

  it('the private constructor closes direct construction', () => {
    // @ts-expect-error — instances come only from the static factory
    void new Call()
  })

  it('unbox(undefined) is an argument, not a zero-arg call (ADR 0003)', () => {
    // @ts-expect-error — undefined is not a folding callback
    Call.from(lookup).unbox(undefined)
  })

  it('the transience rule is checker-enforced: a Box cannot travel through the type', () => {
    // @ts-expect-error — unbox first; the boxed form has no spellable type
    const stored: Call<User, Id> = Call.from(lookup)
    void stored
  })
})

describe('parity with the /call functions', () => {
  it('each lift holds what its counterpart returns', () => {
    expectTypeOf(Call.from(mayBeSync).abortable().call).toEqualTypeOf(
      free.abortable(mayBeSync),
    )
    expectTypeOf(Call.from(mayBeSync).resultify(fail).call).toEqualTypeOf(
      free.resultify(fail, mayBeSync),
    )
  })

  it('.call is what unbox() hands back, and the fold receives it', () => {
    expectTypeOf(Call.from(lookup).call).toEqualTypeOf(lookup)
    Call.from(lookup).unbox((c) => {
      expectTypeOf(c).toEqualTypeOf(lookup)
    })
  })
})

describe('a Call that takes nothing', () => {
  it('typed as a Call<O>, invokes with no argument, lifted or not', () => {
    const load = null as unknown as CallIndex<User>
    expectTypeOf(Call.from(load).invoke()).toEqualTypeOf<User | Promise<User>>()
    expectTypeOf(Call.from(load).abortable().invoke()).toEqualTypeOf<
      AbortablePromise<User>
    >()
  })

  it('inferred from a function with no parameters, does the same', () => {
    const load = null as unknown as () => User
    expectTypeOf(Call.from(load).invoke()).toEqualTypeOf<User>()
    expectTypeOf(Call.from(load).abortable().invoke()).toEqualTypeOf<
      AbortablePromise<User>
    >()
    expectTypeOf(Call.from(load).resultify(fail).invoke()).toEqualTypeOf<
      Promise<Result<User, TypeError>>
    >()
    // @ts-expect-error — it takes nothing, an undefined included
    Call.from(load).invoke(undefined)
  })

  it('an optional input may be left out, lifted or not', () => {
    const load = null as unknown as (id?: Id) => User
    expectTypeOf(Call.from(load).invoke()).toEqualTypeOf<User>()
    expectTypeOf(Call.from(load).invoke('x' as Id)).toEqualTypeOf<User>()
    void Call.from(load).abortable().invoke()
    void Call.from(load)
      .abortable()
      .invoke('x' as Id)
    // @ts-expect-error — a string is not an Id
    Call.from(load).invoke('x')
  })

  it('a required input may not', () => {
    // @ts-expect-error — lookup takes an Id
    Call.from(lookup).invoke()
    // @ts-expect-error — nor once lifted
    void Call.from(lookup).abortable().invoke()
  })

  it('a second, optional parameter is not an input', () => {
    const load = null as unknown as (id: Id, depth?: number) => User
    expectTypeOf(Call.from(load).invoke('x' as Id)).toEqualTypeOf<User>()
    // @ts-expect-error — a Call takes one input
    Call.from(load).invoke('x' as Id, 1)
  })

  it('a function of two arguments is no Call', () => {
    // @ts-expect-error — a Call takes one input
    Call.from((a: number, b: number) => a + b)
  })
})

describe('invoke and the lifts refuse what the held function refuses', () => {
  it('a rest input may be left out, and is no undefined', () => {
    const box = Call.from((...xs: number[]) => xs.map((x) => x.toFixed()))
    expectTypeOf(box.invoke()).toEqualTypeOf<string[]>()
    expectTypeOf(box.invoke(1)).toEqualTypeOf<string[]>()
    // @ts-expect-error — a number, or nothing
    box.invoke(undefined)
    // @ts-expect-error — nor once lifted
    void box.abortable().invoke(undefined)
  })

  it('an optional input takes no void, lifted or not', () => {
    const effect: () => void = () => 123
    const opt = Call.from((s?: string) => s?.toUpperCase())
    opt.invoke(undefined)
    void opt.abortable().invoke(undefined)
    // @ts-expect-error — a void may be anything
    opt.invoke(effect())
    // @ts-expect-error — nor once lifted
    void opt.abortable().invoke(effect())
    // @ts-expect-error — nor as a Result
    void opt.resultify(rejected).invoke(effect())
  })

  it('a union member that takes any does not widen the others', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the case
    const f = null as unknown as ((x: any) => 1) | ((x: string) => 2)
    expectTypeOf(Call.from(f).invoke('a')).toEqualTypeOf<1 | 2>()
    // @ts-expect-error — one member takes a string
    Call.from(f).invoke(123)
    // @ts-expect-error — nor once lifted
    void Call.from(f).abortable().invoke(123)
  })

  it('reads a union of lists and a required last parameter', () => {
    const read = null as unknown as (...args: [] | [string]) => string
    Call.from(read).invoke()
    Call.from(read).invoke('a')
    // @ts-expect-error — a string, or nothing
    Call.from(read).invoke(undefined)
    const last = (...xs: [...string[], number]) => xs.at(-1)
    Call.from(last).invoke(1)
    // @ts-expect-error — the last argument is a number
    Call.from(last).invoke('s')
    // @ts-expect-error — and is required
    Call.from(last).invoke()
  })

  it('takes a function whose this is undefined', () => {
    const f = function (this: undefined, x: number) {
      return x
    }
    expectTypeOf(Call.from(f).invoke(1)).toEqualTypeOf<number>()
  })
})

describe('the documented limits', () => {
  it('a union whose lists differ by an optional parameter is refused', () => {
    const f = null as unknown as
      ((s: string, radix?: number) => 1) | ((s: string) => 2)
    // @ts-expect-error — the members declare lists of different lengths
    Call.from(f).invoke('x')
  })

  it('a union of Calls takes an input every member accepts', () => {
    const disjoint = null as unknown as
      ((s: string) => string) | ((n: number) => string)
    const same = null as unknown as
      ((s: string) => string) | ((s: string) => number)
    // @ts-expect-error — the Call held may be the number one
    Call.from(disjoint).invoke('foo')
    // @ts-expect-error — nor once lifted
    void Call.from(disjoint).abortable().invoke('foo')
    expectTypeOf(Call.from(same).invoke('foo')).toEqualTypeOf<string | number>()
  })

  it('a union with a Call that takes nothing cannot be invoked', () => {
    const mixed = null as unknown as (() => string) | ((s: string) => string)
    // @ts-expect-error — one member needs an input
    Call.from(mixed).invoke()
    // @ts-expect-error — stricter than a direct call, which takes one
    Call.from(mixed).invoke('foo')
  })

  it('of an overloaded function it sees the last overload only', () => {
    const overloaded = null as unknown as {
      (a: 'special'): 1
      (a: string): 2
    }
    // Returns 1 at run time: the call selects the first overload.
    expectTypeOf(Call.from(overloaded).invoke('special')).toEqualTypeOf<2>()
  })

  it('from refuses a function that declares the this it needs', () => {
    class Owner {
      suffix = '!'
      read(this: Owner, s: string): string {
        return s + this.suffix
      }
    }
    const owner = new Owner()
    // eslint-disable-next-line @typescript-eslint/unbound-method -- the case
    const { read } = owner
    // @ts-expect-error — the Box calls it without its receiver
    Call.from(read)
    expectTypeOf(
      Call.from((s: string) => owner.read(s)).invoke('a'),
    ).toEqualTypeOf<string>()
  })

  it('an Error the Call returns joins the error type, at parity', () => {
    const mayReturnOne = null as unknown as (
      id: Id,
    ) => Promise<User | RangeError>
    const failing = null as unknown as (
      reason: unknown,
    ) => Result<User | RangeError, HandledError>
    const lifted = Call.from(mayReturnOne).resultify(failing)
    expectTypeOf(lifted.invoke('x' as Id)).toEqualTypeOf<
      Promise<Result<User | RangeError, HandledError | RangeError>>
    >()
    expectTypeOf(lifted.call).toEqualTypeOf(
      free.resultify(failing, mayReturnOne),
    )
  })
})

describe('the worded gate, pinned by message string', () => {
  it('resultify refuses a Call that is abortable on some paths only', () => {
    const cached = null as unknown as (id: Id) => User | AbortablePromise<User>
    // @ts-expect-error — NotAbortable: those paths would lose their handle
    Call.from(cached).resultify(fail)
  })

  it('resultify takes a Call that always throws, or returns any', () => {
    const throws = (_: Id): never => {
      throw new RangeError()
    }
    expectTypeOf<NotAbortable<typeof throws>>().toEqualTypeOf<unknown>()
    expectTypeOf(
      Call.from(throws)
        .resultify(rejected)
        .invoke('x' as Id),
    ).toEqualTypeOf<Promise<Result<never, Error>>>()
    expectTypeOf<
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the case
      NotAbortable<(id: Id) => any>
    >().toEqualTypeOf<unknown>()
  })

  it('NotAbortable passes a plain Call through', () => {
    expectTypeOf<NotAbortable<typeof fetchUser>>().toEqualTypeOf<unknown>()
  })

  it('NotAbortable is the worded rejection for an already-abortable Call', () => {
    const abortableFetch = Call.from(fetchUser).abortable().call
    void abortableFetch
    expectTypeOf<
      NotAbortable<typeof abortableFetch>
    >().toEqualTypeOf<'This Call is already abortable — resultify would discard the abort handle; invoke it and lift its promise with promise/resultify instead'>()
  })
})

describe('the merged name', () => {
  it('the type meaning is the module type, defaults included', () => {
    expectTypeOf<Call<User, Id>>().toEqualTypeOf<CallIndex<User, Id>>()
    expectTypeOf<Call>().toEqualTypeOf<CallIndex>()
  })

  it('an AsyncCall annotation still comes from /call, one home per name', () => {
    const lifted: AsyncCall<Result<User, TypeError>, Id> = Call.from(
      lookup,
    ).resultify(fail).call
    expectTypeOf(lifted).toEqualTypeOf<AsyncCall<Result<User, TypeError>, Id>>()
  })
})
