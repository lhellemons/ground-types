import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'
import ts from 'typescript'

/**
 * A consumer that exports a value whose inferred type mentions `Success` must
 * be able to emit its own `.d.ts`. `Success`'s marker symbols are private to
 * `/result`; if the type is not reachable through an exported alias,
 * declaration emit fails with TS4023 or TS4058 ("has or is using name
 * '_phantom' … cannot be named"). This compiles a consumer file against the
 * source of `/result`, standing in for `dist`, with `declaration` on and
 * `skipLibCheck` off and expects no declaration diagnostics.
 *
 * An object spread, or an object rest destructuring, of a `Success` or a
 * `Failure` is the open case: it copies the marker properties into a fresh
 * object type, whose symbol keys cannot be named. `spreadCases` pins it, so
 * that a later fix flips it.
 */
const here = dirname(fileURLToPath(import.meta.url))
const resultEntry = resolve(here, '../../src/result/index.js')
const boxEntry = resolve(here, '../../src/result/box.js')
const consumerPath = resolve(here, 'consumer.ts')
const emittedPath = resolve(here, 'wrappers.d.ts')

const consumer = `
import {
  andThen,
  attempt,
  collect,
  failure,
  isFailure,
  isSuccess,
  map,
  success,
} from ${JSON.stringify(resultEntry)}
import type { CollectGuard, Result } from ${JSON.stringify(resultEntry)}

class Invalid extends Error {
  readonly code = 'invalid' as const
}
class Other extends Error {
  readonly other = 1 as const
}
declare const r: Result<number | undefined, Invalid>

export const one = success(1)
export const nothing = success(undefined)
export function parse(n: number) {
  return n > 0 ? success(n) : failure(new Invalid())
}
export function narrowed() {
  if (isSuccess(r)) return r
  return undefined
}

declare const mixed: Result<number | string, Invalid>
declare const shapes: Result<{ id: string } | { name: string }, Invalid>

export function narrowedByTypeof() {
  if (isSuccess(mixed) && typeof mixed === 'number') return mixed
  return undefined
}
export function narrowedByIn() {
  if (isSuccess(shapes) && 'id' in shapes) return shapes
  return undefined
}
declare const failed: Result<number | string, Invalid | Other>
export function failureNarrowedByInstanceof() {
  if (isFailure(failed) && failed instanceof Invalid) return failed
  return undefined
}
export function failureNarrowedByIn() {
  if (isFailure(failed) && 'code' in failed) return failed
  return undefined
}

class InvalidId extends Error {
  readonly kind = 'InvalidId' as const
}
class InvalidCount extends Error {
  readonly kind = 'InvalidCount' as const
}
declare function id(raw: string): Result<string, InvalidId>
declare function countOf(raw: number): Result<number, InvalidCount>
class Door {
  constructor(
    readonly id: string,
    readonly count: number,
  ) {}
}

export function annotated(raw: string): Result<Door, InvalidId | InvalidCount> {
  return map(
    ({ id, count }: { id: string; count: number }) => new Door(id, count),
    collect({ id: id(raw), count: countOf(1) }),
  )
}
export function collectedUnannotated(raw: string) {
  return map(
    ({ id, count }: { id: string; count: number }) => new Door(id, count),
    collect({ id: id(raw), count: countOf(1) }),
  )
}
export function collectedAndThen(raw: string) {
  return andThen(
    ({ id }: { id: string }) => success(new Door(id, 0)),
    collect({ id: id(raw) }),
  )
}
export function collectedParts(raw: string) {
  return collect({ id: id(raw), count: countOf(1) })
}
export function collectedTuple(raw: string) {
  return collect([id(raw), countOf(1)])
}
export function collectedList(raws: string[]) {
  return collect(raws.map(id))
}
export function collectedBuild(raw: string) {
  return collect(
    { id: id(raw), count: countOf(1) },
    ({ id, count }) => new Door(id, count),
  )
}
export function collectedBuildAnnotated(
  raw: string,
): Result<Door, InvalidId | InvalidCount> {
  return collect(
    { id: id(raw), count: countOf(1) },
    ({ id, count }) => new Door(id, count),
  )
}
export const attempted = (raw: string) =>
  attempt((take) => new Door(take(id(raw)), take(countOf(1))))
export function parseAll<T>(
  raws: string[],
  parse: (raw: string) => Result<T, InvalidId>,
) {
  return collect(raws.map(parse))
}
export function wrapped<
  P extends Record<string, unknown> & Record<symbol, never> & CollectGuard<P>,
>(parts: P) {
  return collect(parts)
}
export function attemptedAnnotated(
  raw: string,
): Result<Door, InvalidId | InvalidCount> {
  return attempt((take) => new Door(take(id(raw)), take(countOf(1))))
}
`

const header = `
import { failure, isFailure, isSuccess, success } from ${JSON.stringify(resultEntry)}
import type { Result } from ${JSON.stringify(resultEntry)}
class Invalid extends Error {
  readonly code = 'invalid' as const
}
declare const record: Result<{ id: string }, Invalid>
`
const spreadCases = {
  'a Success spread into an object': {
    code: `export const spreadSuccess = { ...success({ id: 'x' }) }`,
    typed: `export const spreadSuccess: { id: string } = { ...success({ id: 'x' }) }`,
  },
  'a narrowed Success spread with an extra member': {
    code: `export function spreadNarrowed() {
  if (isSuccess(record)) return { ...record, extra: 1 }
  return undefined
}`,
    typed: `export function spreadNarrowed(): { id: string; extra: number } | undefined {
  if (isSuccess(record)) return { ...record, extra: 1 }
  return undefined
}`,
  },
  'a Failure spread into an object': {
    code: `export const spreadFailure = { ...failure(new Invalid()) }`,
    typed: `export const spreadFailure: { readonly code: 'invalid' } = { ...failure(new Invalid()) }`,
  },
  'a narrowed Failure read with object rest': {
    code: `export function failureRest() {
  if (isFailure(record)) {
    const { code, ...others } = record
    return { code, others }
  }
  return undefined
}`,
    typed: `export function failureRest(): { code: 'invalid'; others: object } | undefined {
  if (isFailure(record)) {
    const { code, ...others } = record
    return { code, others }
  }
  return undefined
}`,
  },
  'a narrowed Success read with object rest': {
    code: `export function rest() {
  if (isSuccess(record)) {
    const { id, ...others } = record
    return { id, others }
  }
  return undefined
}`,
    typed: `export function rest(): { id: string; others: object } | undefined {
  if (isSuccess(record)) {
    const { id, ...others } = record
    return { id, others }
  }
  return undefined
}`,
  },
}

function compile(
  emit: boolean,
  text = consumer,
  emitted = '',
): {
  diagnostics: string[]
  declarations: string
} {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    strict: true,
    declaration: true,
    skipLibCheck: false,
    noEmit: !emit,
    emitDeclarationOnly: emit,
  }
  const host = ts.createCompilerHost(options)
  const { readFile, fileExists, getSourceFile } = host
  const virtual = new Map([[consumerPath, text]])
  if (emitted) virtual.set(emittedPath, emitted)
  host.fileExists = (file) => virtual.has(file) || fileExists(file)
  host.readFile = (file) => virtual.get(file) ?? readFile(file)
  host.getSourceFile = (file, languageVersion, ...rest) => {
    const own = virtual.get(file)
    return own === undefined
      ? getSourceFile(file, languageVersion, ...rest)
      : ts.createSourceFile(file, own, languageVersion, true)
  }
  let declarations = ''
  host.writeFile = (file, text) => {
    if (file.endsWith('consumer.d.ts')) declarations = text
  }
  const program = ts.createProgram([consumerPath], options, host)
  const source = program.getSourceFile(consumerPath)
  if (emit) program.emit(source, undefined, undefined, true)
  const diagnostics = [
    ...program.getSyntacticDiagnostics(source),
    ...program.getSemanticDiagnostics(source),
    ...program.getDeclarationDiagnostics(source),
  ].map(
    (d) =>
      `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
  )
  return { diagnostics, declarations }
}

describe('declaration emit for a consumer', { timeout: 30_000 }, () => {
  /* The tests compile synchronously; a timer turn before each lets the
     worker answer Vitest's RPC on a slow runner (see built-package.test.ts). */
  beforeEach(() => new Promise<void>((done) => setTimeout(done, 0)))

  it('writes a narrowed Success as SuccessMarkers, and a narrowed Failure as FailureMarkers', () => {
    const { diagnostics, declarations } = compile(true)
    expect(diagnostics).toEqual([])
    const declared = (name: string) => {
      const start = declarations.indexOf(`export declare function ${name}(`)
      expect(start).toBeGreaterThanOrEqual(0)
      const next = declarations.slice(start).search(/\n(export )?declare /)
      return declarations.slice(start, next === -1 ? undefined : start + next)
    }
    expect(declared('narrowedByTypeof')).toMatch(
      /number & import\(.*\)\.SuccessMarkers</,
    )
    expect(declared('narrowedByIn')).toMatch(/\.SuccessMarkers</)
    expect(declared('failureNarrowedByInstanceof')).toMatch(/\.FailureMarkers</)
    expect(declarations).not.toContain('_phantom')
  })

  describe.each(Object.entries(spreadCases))('%s', (_name, { code, typed }) => {
    it('still fails with TS4023 or TS4058, naming a marker symbol: the spread or rest copies marker properties whose symbol keys cannot be named', () => {
      const { diagnostics } = compile(true, header + code)
      expect(diagnostics.length).toBeGreaterThan(0)
      for (const diagnostic of diagnostics)
        expect(diagnostic).toMatch(
          /^TS40(23|58): .*name '_(phantom|value|error)' from external module ".*\/src\/result\/index" but cannot be named/,
        )
    })

    it('emits with an explicit type on the exported value', () => {
      expect(compile(true, header + typed).diagnostics).toEqual([])
    })
  })

  it('can name the types success(), failure(), isSuccess(), collect() and attempt() infer', () => {
    expect(compile(false).diagnostics).toEqual([])
  })

  it('writes the exported Failed, not the module-private ErrorOf, for a generic collect', () => {
    const { diagnostics, declarations } = compile(true)
    expect(diagnostics).toEqual([])
    expect(declarations).toContain('export declare function wrapped')
    expect(declarations).toMatch(/\.Failed</)
    expect(declarations).not.toContain('ErrorOf')
    // Every declaration but `parseAll`'s is free of the module-private path.
    const lines = declarations.split('\n')
    const parseAll = lines.filter((line) =>
      line.includes('export declare function parseAll'),
    )
    expect(parseAll).toHaveLength(1)
    expect(
      lines
        .filter((line) => !line.includes('export declare function parseAll'))
        .join('\n'),
    ).not.toContain('result/internal')
    // The known exception, kept as a non-goal (ADR 0001, #120): a generic
    // list names `ValueOf`.
    expect(parseAll[0]).toContain('internal.js").ValueOf<')
    expect(parseAll[0]).toContain('.Failed<')
  })

  it('emits a checkable declaration for a generic wrapper of result and Result.from (#204)', () => {
    // The factories' signatures must emit as nameable types here, and the
    // emitted declaration must check; the built package's own constraint
    // (no module-private name) is pinned in built-package.test.ts.
    const wrappers = `
import { result } from ${JSON.stringify(resultEntry)}
import { Result as Box } from ${JSON.stringify(boxEntry)}
export const lift = <T>(x: T) => result(x)
export const liftBox = <T>(x: T) => Box.from(x).unbox()
export const mapped = <T>(xs: T[]) => xs.map(result)
export const chained = <T>(p: Promise<T>) => p.then(result)
`
    const { diagnostics, declarations } = compile(true, wrappers)
    expect(diagnostics).toEqual([])
    for (const name of ['lift', 'liftBox', 'mapped', 'chained'])
      expect(declarations).toContain(`export declare const ${name}: `)
    expect(compile(false, declarations).diagnostics).toEqual([])
    // The emitted declaration, imported by a consumer of its own, keeps the
    // value and error arms of each wrapper.
    const downstream = `
import { chained, lift, liftBox, mapped } from './wrappers.js'
import type { Result } from ${JSON.stringify(resultEntry)}
class Invalid extends Error {
  readonly code = 'invalid' as const
}
type Equal<A, B> =
  (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2
    ? true
    : false
type Arms = Result<number, Invalid>
export const a: Equal<ReturnType<typeof lift<number | Invalid>>, Arms> = true
export const b: Equal<ReturnType<typeof liftBox<number | Invalid>>, Arms> = true
export const c: Equal<ReturnType<typeof mapped<number | Invalid>>, Arms[]> = true
export const d: Equal<ReturnType<typeof chained<number | Invalid>>, Promise<Arms>> = true
`
    expect(compile(false, downstream, declarations).diagnostics).toEqual([])
  })
})
