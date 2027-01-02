/* Module-private: absent from the package's exports map, like
   `/result`'s `internal.ts`. */

import type { Call } from './types.js'

/**
 * Invokes a {@link Call} with the input it was given, if any: an absent input
 * stays absent, and an explicit `undefined` is passed on. A Call takes one
 * input, so any further arguments are dropped.
 */
export function invokeWith<O, I>(
  call: Call<O, I>,
  input: [] | [I],
): O | Promise<O> {
  return input.length === 0 ? (call as () => O | Promise<O>)() : call(input[0])
}
