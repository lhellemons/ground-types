/* Module-private types of the two lifts. Absent from the package's exports
   map: it ships in `dist` so declaration emit can reference it, but a
   consumer cannot import it. */

/**
 * The call without an input that a lift of `C` adds when `C`'s own input is
 * optional, and `unknown`, which adds nothing, for any other Call. It comes
 * before the lifted Call in an intersection, so that a type that reads one
 * signature off the lift reads the one with the input.
 */
export type WithoutInput<C, Out> = C extends (...input: infer P) => unknown
  ? P extends []
    ? unknown
    : [] extends P
      ? () => Out
      : unknown
  : unknown

/** What `C` returns or resolves with. */
export type OutputOf<C> = C extends (...input: never) => infer Out
  ? Awaited<Out>
  : never
