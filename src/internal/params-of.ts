/* Module-private, shared by `/fn/box` and `/call/box`, which import it as a
   type only. Absent from the package's exports map: it ships in `dist` so
   declaration emit can reference it, but a consumer cannot import it. */

/**
 * The parameter list every member of `F` accepts: `Parameters<F>` for a
 * single function. For a union of functions it is the intersection of their
 * lists, so an argument only some members take is refused, and it is `never`
 * when the lists differ in length. For an overloaded function it is the last
 * overload's list.
 */
export type ParamsOf<F> = [F] extends [
  (...args: infer P extends unknown[]) => unknown,
]
  ? P
  : never
