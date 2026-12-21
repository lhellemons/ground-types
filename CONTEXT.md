# Context — ground-types

The ubiquitous language of this library. Use these exact terms in code,
docs, and issues. This file is a glossary and nothing else: no
implementation notes, no roadmap, no rationale for design decisions
(those belong in `docs/adr/`).

The library has three parts, designed together rather than merged by
accident: the **functional primitives** (Maybe, Result, and the
composition helpers over them), the **domain building blocks** (Brand,
Value Object, Entity, and their factories), and the **asynchrony
vocabulary** (Call, Abortable Promise, Abort, State).

Dependencies run one way, and only one way. The building blocks are
expressed in terms of the primitives — a factory reports failure as a
Result — never the reverse. The asynchrony vocabulary is expressed in
terms of the primitives too: an asynchronous operation reports failure as
a Result, and a Result never knows anything about asynchrony.

## Ground Type

A type with no free type variables: fully concrete, standing on nothing
further. The library's name claims that the types here are the concrete
ground your domain model is built on, and that they are the groundwork
laid before any domain modelling starts.

## Functional primitives

### Maybe

A value that may be absent, encoded unboxed as `T | undefined`. `Maybe`
is the type; **Just** is the present case and **Nothing** the absent
one. A Maybe never wraps another Maybe — `Maybe<Maybe<T>>` and `Maybe<T>`
are mutually assignable, so nesting cannot be represented, not merely
avoided by convention.

A Maybe knows exactly one absence: Nothing is `undefined`, and a `null`
is a value — a Just. An API that signals absence with `null` is bridged
at the boundary with `fromNullable`, which folds `null` into Nothing
rather than letting it travel as a present value.

_Avoid_: Option, Some, None, nullable.

### Result

The outcome of a fallible operation: either a **Success** carrying the
value, or a **Failure** carrying an `Error`. Unboxed — a Success _is_
the value and a Failure _is_ the Error, discriminated by
`Error.prototype` being on the value's prototype chain (a value whose chain
cannot be read, such as a hostile Proxy, is a Success). Because the encoding
is unboxed, a Result of a Result cannot be represented; chaining a second
fallible step is `andThen`, never nested `map`.

_Avoid_: Either, Left, Right, Ok, Err, error tuple.

### Success

The value-carrying case of a Result. A Success is never an Error — that
exclusion is enforced in the type, within the known limits recorded in
docs/adr/0001-unboxed-maybe-and-result.md, which is what makes the unboxed
encoding safe.

### Failure

The Error-carrying case of a Result. A Failure keeps its concrete Error
subclass, so a caller can branch on the specific error type it was
given.

_Avoid_: Reason, fault, err.

### Collect

To **collect** is to fan several Results in, whether they come as an
**object of parts** (an object whose members are the parts), a tuple or a
list: the first Failure among the members of the object, tuple or list, or
the parts themselves with every member unboxed. The imperative counterpart
is **Attempt**.

_Avoid_: all, sequence, traverse (a fan-in that needs a Box; see
docs/adr/0001-unboxed-maybe-and-result.md).

### Attempt

To **attempt** is to run a body that unboxes Results with **Take**: the
Attempt is the Failure its own Take's leave brings it, or the body's value;
a leave of another Attempt's Take passes through it. The declarative
counterpart is **Collect**.

_Avoid_: try, do-notation.

### Take

To **take** a part is to unbox its value inside the **Attempt** that hands
it out, or to leave that Attempt with the part's Failure. Each Attempt hands
out its own Take.

_Avoid_: unwrap, await, yield, assertSuccess.

### Best Effort

A value usable as it stands together with the **diagnostics** gathered
while it was built: `BestEffort<T, D>`, a value and an ordered list.
Boxed, like State. A Best Effort is not a Result type: it becomes a
Result only through `toResult`, which is a Failure when the list holds
anything and the value otherwise. To **recover** is to enter from a
Result, taking a Failure as a fallback value with the error recorded as
a diagnostic, or, with `recoverWith`, with what its `diagnose` makes of
the error; to **note** is to append diagnostics
without touching the value; to **gather** is to fan a list of Best
Efforts in, every value kept and every diagnostic in part order. An
optional part that may also carry a diagnostic is a Best Effort of a
Maybe.

_Avoid_: Writer, partial, lenient, Validated, Warning (for the type).

### Diagnostic

What a Best Effort records about how its value was built: any value a
consumer chooses, an `Error` included, carried in the order it was
gathered. A diagnostic is not a Failure: it does not stop the value.
`toResult` has no predicate: any diagnostic makes it a Failure. Which
diagnostics block is the consumer's decision, made on the list itself.

_Avoid_: warning (as a type name), issue, problem, log.

### Mapper

A function of exactly one argument: the unary special case of Function,
and the shape the combinators compose over. To **compose** two Mappers is
to read them right to left — `compose(f, g)(x)` is `f(g(x))`. To **pipe**
a value through a sequence of Mappers is to read them left to right and
apply them immediately — `pipe(x, f, g)` is `g(f(x))`. The two differ in
both direction and shape: `compose` builds a reusable Mapper without a
value in hand, `pipe` always has the value and runs the chain now. To
**curry** is to let a function either take its input now or hand back a
Mapper that will take it later, decided by how many arguments were
passed and never by their value.

_Avoid_: Transformer, converter, flow, chain, partial application.

### Act

To **act** on a value is to run a side effect over it and hand it back
unchanged: the value flows through untouched, and whatever the side
effect returns is discarded. Unrelated to _Action_, which the Call entry
rejects as a name for a callable — an Act is something done _to_ a value
in passing, never the callable itself. The conditional forms —
**ifSuccess**, **ifFailure**, **ifJust**, **ifNothing** — act only when
the value has that case; they belong to this entry and carry no
vocabulary of their own.

_Avoid_: tap, peek, inspect (side effects over a passing value), Action
(see Call).

### Box

A transient chain builder over an unboxed value or function: enter
through a static factory, chain, and leave through a **terminal**. To
**unbox** is to leave a Box, receiving what it holds; each class also
names what it holds with a getter (`value`, `result`, `fn`, `call`), and
`Fn`'s `apply` and `Call`'s `invoke` terminate by running the held
function. To **box** a value is to put it in a Box through one of the
static factories; `Result.box` is the way in for a `Result` already in
hand. A Box exists between the factory and the terminal and nowhere
else — never stored in a field, never a parameter or return type, never
held across an `await`; everything stored or passed stays unboxed.

There are four Box classes — `Maybe`, `Result`, `Fn`, `Call` — one per
module, each at its module's `/box` subpath and re-exported from the
root; a Best Effort has none. Lowercase is the functional namespace;
capitalised is the Box class in value position and the module's unboxed
type in type position. The Result Box also enters through fan-in:
`Result.collect` and `Result.attempt` box what **Collect** and
**Attempt** return.

_Boxed_ describes an encoding that allocates a runtime object; a _Box_
is this transient object. A State is boxed but is not a Box — a State is
stored, a Box is released.

_Avoid_: Chain, Wrapper, Builder, Monad, container, fluent interface,
unwrap (a Box is not a Wrapper).

## Domain building blocks

### Brand

A phantom marker attached to a type so that two structurally identical
types are not interchangeable. **Branded** is the type constructor that
applies a Brand to an underlying type. A Brand exists only at compile
time and has no runtime representation.

_Avoid_: Nominal, tag, opaque type, newtype.

### Value Object

A domain object defined entirely by its value, with no identity: two
Value Objects with equal values are the same Value Object. A
**Primitive Value Object** is the common case — a Branded primitive
(string, number, boolean, null) with a validating constructor. A
**Compound Value Object** is defined by several values at once and
carries a `key` that expresses them as one.

_Avoid_: Wrapper, struct, record, DTO (a DTO is the untrusted input a
Value Object is built _from_).

### Entity

A domain object with identity: it carries an `id`, and it stays the same
Entity as its values change. Identity, not value, decides sameness.

Note for readers coming from a consuming project: this is the tactical
DDD building block. A consumer's own glossary may forbid the word
"entity" for its own concepts — Slider does, reserving it so that its
Pieces are never called entities. That prohibition is about Slider's
language, not this library's, and the two do not conflict.

_Avoid_: Model, object, record, actor.

### DTO

The plain data shape a domain object is constructed from or serialised
to; one coming in is untrusted. A DTO carries no invariants; validating a
DTO into a domain object is the factory's job.

_Avoid_: Payload, raw, JSON, props.

### Factory

The construction seam of a domain object: it takes a DTO, validates it,
and returns either the domain object or a Failure explaining why the DTO
was not admissible. A Factory is the only sanctioned way to turn
untrusted data into a domain object. `DomainObjectFactory` describes the
`from(dto)` seam. A Primitive Value Object Factory also has a callable
throwing form.

_Avoid_: Parser, validator, builder, constructor (a constructor cannot
report failure as a value).

### DTO Source

The other direction of a Factory's seam: a domain object that exposes a
`dto`, the DTO of its current values. Where a Factory built the object,
that DTO round-trips back through it; a Domain Error has no Factory, and
its DTO goes one way. A DTO Source is not itself a DTO — it
is the domain object's own capability to produce one — and it carries no
invariants of its own.

_Avoid_: Serializable, DTO (a DTO Source is not the untrusted data; see
the DTO entry above), toJSON, export.

### Domain Error

A Failure that names the domain rule that was broken: a `code`, a string
literal naming its kind, so that a caller can branch on it, and `params`,
the JSON-valued data that rule needs to explain itself. A Domain Error is
a DTO Source whose DTO is its **Error DTO**, `{ code, params }`: the form
in which it crosses the wire or reaches the UI. The Error DTO is one-way:
no Factory or registry of codes turns it back into a Domain Error. Where
it arrives, an Error DTO is a DTO like any other: untrusted.

_Avoid_: AppError, CodedError, BusinessError, Exception, ValidationError
(as the general term), ErrorDto (in code the Error DTO is `ErrorDTO`, as
DTO Source is `DTOSource`; it is not a term of its own).

### Intern

To canonicalise a Value Object so that equal values are represented by
one shared instance, making reference equality agree with value
equality. The **Intern Registry** holds those canonical instances weakly: sameness
holds while an instance is live.

_Avoid_: Cache, pool, memoize (interning is about identity of equals,
not about avoiding recomputation).

## Asynchrony

### Call

A function that performs an action, produces data, or both. A Call may
take an input or not, may produce an output or not, and may settle
synchronously or asynchronously. An **Async Call** is one that always
returns a Promise, and an **Abortable Call** is an Async Call whose
promise is abortable.

The freedom to settle either way belongs to the Call a consumer writes: a
lookup that happens to be in memory should not have to pretend otherwise.
It does not belong to a Call this library hands back from a lift, where
the answer is known and always the same one — hence the two narrower
names.

A Call is the thing you invoke, never the work in flight — the work in
flight is an Abortable Promise.

_Avoid_: Task (in TypeScript FP a `Task<A>` is `() => Promise<A>`: no
input, always async, which a Call is not), Operation, Command, Action,
Job, Handler.

### Abortable Promise

A Promise that can be aborted at any point before it settles, rejecting
with an Abort Error when it is. Abort propagates upstream: aborting a
promise derived through `then` aborts the one it derived from, so a chain
aborts as one unit.

To **detach** an Abortable Promise is to sever that upstream link, giving
it an abort lifetime of its own while it still settles from its source.
Reach for it at a branch point, where two consumers share one source and
neither should be able to cancel the other. See
[docs/adr/0002-abort-propagation.md](./docs/adr/0002-abort-propagation.md).

_Avoid_: Cancellable promise, deferred, future, task.

### Abort

To stop an operation in flight, through an `AbortSignal`. An **Abort
Error** is what an aborted operation rejects with. It carries the
platform's `AbortError` name, so an abort raised by this library and one
raised by `fetch` are indistinguishable — which is why aborts are
recognised by that name rather than by class or by identity.

Because an Abort Error is an Error, it is a Failure: an abort travels
through `Result`-returning code with its concrete class intact.

_Avoid_: Cancel, cancellation, terminate, kill, interrupt.

### State

Where an asynchronous operation currently is: initial, pending,
fulfilled, or rejected. An operation that has finished, either way, is
**settled**.

State is about time; Result is about outcome. Only State has a case for
an operation that has not finished, and only Result guarantees an Error
in its failing case — a rejection can carry anything at all, which is
what `fail` exists to narrow. The **settled Result** of a State is
therefore a Maybe: Nothing while the operation is still running, because
a Result answers a question an unfinished operation has not yet answered.
An operation that produces nothing is the exception the encoding cannot
express: its Success is absent, and so is Nothing, so the settled Result
of a finished action is indistinguishable from that of a running one.
Ask whether such an operation is settled, not what its Result is.

Unlike Maybe and Result, State is boxed. Four cases cannot be
discriminated by a primitive check on an unboxed value.

_Avoid_: Status, Loading, Idle, AsyncState, RemoteData.
