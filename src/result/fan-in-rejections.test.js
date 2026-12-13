import process from 'node:process'
import { setTimeout } from 'node:timers'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { attempt, collect, failure } from './index.js'

// Kept as .js: tsconfig deliberately omits @types/node, so the `node:`
// modules would not typecheck from a .ts file, and a Promise-returning body
// needs no cast here.

const bad = failure(new Error('bad'))
const later = () => new Promise((resolve) => setTimeout(resolve, 0))

/** Every reason Node reported as unhandled during the test. */
let unhandled
let runnerListeners
const record = (reason) => unhandled.push(reason)

// The runner's own listeners fail a run on any unhandled rejection, so they
// step aside for each test here.
beforeEach(() => {
  unhandled = []
  runnerListeners = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection')
  process.on('unhandledRejection', record)
})
afterEach(() => {
  process.off('unhandledRejection', record)
  for (const listener of runnerListeners) {
    process.on('unhandledRejection', listener)
  }
})

/** Waits until every rejection has settled and been reported. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

/** Calls `take` with a Failure and swallows its leave. */
const swallow = (take) => {
  try {
    take(bad)
  } catch {
    // the case under test: a leave that does not reach its attempt
  }
}

/** The token that `take` throws is frozen, is no Error and holds its Failure. */
const isLeave = (reason) =>
  !(reason instanceof Error) && reason?.failure === bad

describe('the rejection of a Promise that attempt refused', () => {
  it('with the attempt own leave is dropped, whether take met the Failure before or after the refusal', async () => {
    expect(() => attempt(async (take) => take(bad))).toThrow(TypeError)
    expect(() =>
      attempt(async (take) => {
        await later()
        take(bad)
      }),
    ).toThrow(TypeError)
    await settle()
    expect(unhandled).toEqual([])
  })

  it('with anything else is reported once when nobody handles it', async () => {
    const bug = new Error('bug')
    const reject = (reason) => async () => {
      await later()
      throw reason
    }
    expect(() => attempt(reject(bug))).toThrow(TypeError)
    expect(() => attempt(reject('not an Error'))).toThrow(TypeError)
    await settle()
    expect(unhandled).toEqual([bug, 'not an Error'])
  })

  it('with anything else is reported once too when take met a Failure the body swallowed', async () => {
    const bug = new Error('bug')
    const reject = (reason) => async (take) => {
      swallow(take)
      await later()
      swallow(take)
      throw reason
    }
    expect(() => attempt(reject(bug))).toThrow(TypeError)
    expect(() => attempt(reject('not an Error'))).toThrow(TypeError)
    await settle()
    expect(unhandled).toEqual([bug, 'not an Error'])
  })

  it('that its holder handles is not reported', async () => {
    const bug = new Error('db down')
    const caught = []
    const shared = later().then(() => {
      throw bug
    })
    shared.catch((reason) => caught.push(reason))
    expect(() => attempt(() => shared)).toThrow(TypeError)
    const handledAfterwards = later().then(() => {
      throw bug
    })
    expect(() => attempt(() => handledAfterwards)).toThrow(TypeError)
    handledAfterwards.catch((reason) => caught.push(reason))
    await settle()
    expect(caught).toEqual([bug, bug])
    expect(unhandled).toEqual([])
  })

  it('that its holder handles is reported all the same when take met a Failure', async () => {
    const bug = new Error('db down')
    const shared = later().then(() => {
      throw bug
    })
    shared.catch(() => undefined)
    expect(() =>
      attempt((take) => {
        swallow(take)
        return shared
      }),
    ).toThrow(TypeError)
    await settle()
    expect(unhandled).toEqual([bug])
  })

  it('with the leave of an enclosing attempt is reported, whether or not its own take met a Failure', async () => {
    const run = (first) =>
      attempt((outer) => {
        attempt(async (take) => {
          first(take)
          await later()
          outer(bad)
        })
      })
    expect(() => run(() => undefined)).toThrow(TypeError)
    expect(() => run(swallow)).toThrow(TypeError)
    await settle()
    expect(unhandled.map(isLeave)).toEqual([true, true])
  })
})

describe('a take that outlives its attempt', () => {
  it('attaches one handler when a constructor getter of the refused Promise calls it again', async () => {
    const bug = new Error('bug')
    let kept
    let reject
    const promise = new Promise((_, rejectIt) => {
      reject = rejectIt
    })
    expect(() =>
      attempt((take) => {
        kept = take
        return promise
      }),
    ).toThrow(TypeError)
    let reads = 0
    Object.defineProperty(promise, 'constructor', {
      get() {
        reads += 1
        if (reads === 1) swallow(kept)
        return Promise
      },
    })
    swallow(kept)
    expect(reads).toBe(1)
    reject(bug)
    await settle()
    expect(unhandled).toEqual([bug])
  })

  it('does not keep the refused value alive, and still drops a late leave after a collection', async () => {
    setFlagsFromString('--expose-gc')
    const gc = runInNewContext('gc')
    const kept = []
    const refuse = (make) => {
      const value = make()
      expect(() =>
        attempt((take) => {
          kept.push(take)
          return value
        }),
      ).toThrow(TypeError)
      return new WeakRef(value)
    }
    const refs = [
      refuse(() => Promise.resolve({})),
      refuse(() => (function* () {})()),
      refuse(() => ({ then: () => undefined })),
    ]
    expect(() =>
      attempt(async (take) => {
        await settle()
        take(bad)
      }),
    ).toThrow(TypeError)
    // A WeakRef target stays live until the end of the current job.
    await later()
    gc()
    expect(refs.map((ref) => ref.deref())).toEqual([
      undefined,
      undefined,
      undefined,
    ])
    expect(kept).toHaveLength(3)
    await settle()
    await settle()
    expect(unhandled).toEqual([])
  })
})

/* A refused value on which attaching the handler throws. */
const unattachable = {
  'a generator': () => (function* () {})(),
  'a thenable': () => ({ then: () => undefined }),
  'a Promise whose constructor getter throws': () =>
    Object.defineProperty(new Promise(() => undefined), 'constructor', {
      get() {
        throw new Error('constructor')
      },
    }),
}

const thrownBy = (run) => {
  try {
    run()
  } catch (thrown) {
    return thrown
  }
  throw new Error('nothing was thrown')
}

describe.each(Object.entries(unattachable))(
  'a refused value that takes no handler: %s',
  (_name, make) => {
    it('leaves a later take of a Failure to throw its leave', () => {
      let kept
      expect(() =>
        attempt((take) => {
          kept = take
          return make()
        }),
      ).toThrow(TypeError)
      expect(isLeave(thrownBy(() => kept(bad)))).toBe(true)
    })

    it('leaves attempt to throw its own TypeError after a swallowed leave', () => {
      expect(() =>
        attempt((take) => {
          swallow(take)
          return make()
        }),
      ).toThrow('attempt requires its body to return a plain value')
    })
  },
)

describe('a native Promise to which no handler can be attached', () => {
  /** A subclass whose constructor does not pass on the executor. */
  class Sealed extends Promise {
    constructor() {
      let rejectIt
      super((_, reject) => {
        rejectIt = reject
      })
      this.reject = rejectIt
    }
  }

  const native = () => {
    let reject
    const promise = new Promise((_, rejectIt) => {
      reject = rejectIt
    })
    return { promise, reject }
  }

  it.each([
    [
      'its constructor is no object',
      () => {
        const made = native()
        made.promise.constructor = 1
        return made
      },
    ],
    [
      'its species getter throws',
      () => {
        const made = native()
        made.promise.constructor = {
          get [Symbol.species]() {
            throw new Error('species')
          },
        }
        return made
      },
    ],
    [
      'its subclass constructor does not pass on the executor',
      () => {
        const promise = new Sealed()
        return { promise, reject: promise.reject }
      },
    ],
  ])(
    'has its rejection with the attempt own leave reported: %s',
    async (_name, make) => {
      const { promise, reject } = make()
      let kept
      expect(() =>
        attempt((take) => {
          kept = take
          return promise
        }),
      ).toThrow(TypeError)
      reject(thrownBy(() => kept(bad)))
      await settle()
      expect(unhandled.map(isLeave)).toEqual([true])
    },
  )
})

describe('a handler attached before the Promise could take none', () => {
  it('gets the attempt own leave, which is not reported', async () => {
    let reject
    const promise = new Promise((_, rejectIt) => {
      reject = rejectIt
    })
    const caught = []
    promise.catch((reason) => caught.push(reason))
    promise.constructor = 1
    let kept
    expect(() =>
      attempt((take) => {
        kept = take
        return promise
      }),
    ).toThrow(TypeError)
    reject(thrownBy(() => kept(bad)))
    await settle()
    expect(caught.map(isLeave)).toEqual([true])
    expect(unhandled).toEqual([])
  })
})

describe('the rejection of a Promise that collect refused from its build', () => {
  it('with the leave of an enclosing attempt is reported', async () => {
    expect(() =>
      attempt((take) =>
        collect({ n: 1 }, async () => {
          await later()
          take(bad)
        }),
      ),
    ).toThrow(TypeError)
    await settle()
    expect(unhandled.map(isLeave)).toEqual([true])
  })
})

describe('a value of another realm', () => {
  const foreignGenerator = runInNewContext('(function* () {})')
  const foreignAsyncGenerator = runInNewContext('(async function* () {})')
  const foreignAsync = runInNewContext('(async (take, part) => take(part))')

  it('a generator or a Promise is refused by attempt and by collect after build', () => {
    for (const make of [
      foreignGenerator,
      foreignAsyncGenerator,
      () => foreignAsync((part) => part, 1),
    ]) {
      expect(() => attempt(() => make())).toThrow(TypeError)
      expect(() => collect({ n: 1 }, () => make())).toThrow(TypeError)
    }
  })

  it('a Promise that rejects with the attempt own leave is not reported', async () => {
    expect(() => attempt((take) => foreignAsync(take, bad))).toThrow(TypeError)
    await settle()
    expect(unhandled).toEqual([])
  })
})
