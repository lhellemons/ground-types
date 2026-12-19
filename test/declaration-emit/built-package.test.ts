import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import ts from 'typescript'

/**
 * A consumer of the *built* package must be able to emit its own `.d.ts`.
 * `test/declaration-emit/result.test.ts` imports the source by absolute path,
 * where TypeScript can name the module-private `internal.js`; through the
 * exports map it cannot, and a signature that mentions an internal alias
 * fails with TS2742. This builds the package into a temporary
 * `node_modules/@lhellemons/ground-types` (the real `package.json`, so the
 * real exports map; nothing is read from or written to `dist`) and compiles
 * a consumer against it with NodeNext resolution.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const tsc = resolve(root, 'node_modules/typescript/bin/tsc')
let work = ''

const consumer = `
import { result } from '@lhellemons/ground-types/result'
export const lift = <T>(x: T) => result(x)
export const explicit = <E extends Error>(x: number | E) => result<number, E>(x)
export const mapped = <T>(xs: T[]) => xs.map(result)
export const chained = <T>(p: Promise<T>) => p.then(result)
`

/* Compiled against the emitted declarations: each assignment fails to
   compile unless the instantiation has exactly the expected arms. */
const downstream = `
import type { Result } from '@lhellemons/ground-types/result'
import type { explicit, lift, mapped, chained } from './consumer.js'
class Invalid extends Error {
  readonly code = 'invalid' as const
}
type Equal<A, B> =
  (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2
    ? true
    : false
export const a: Equal<ReturnType<typeof explicit<Invalid>>, Result<number, Invalid>> = true
export const b: Equal<ReturnType<typeof mapped<number | Invalid>>, Result<number, Invalid>[]> = true
export const c: Equal<ReturnType<typeof chained<number>>, Promise<Result<number, never>>> = true
export const d: Equal<ReturnType<typeof lift<number | Invalid>>, Result<number, Invalid>> = true
`

function compile(files: Record<string, string>, emit: boolean) {
  const paths = Object.fromEntries(
    Object.entries(files).map(([name, text]) => [join(work, name), text]),
  )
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
  host.fileExists = (f) => f in paths || fileExists(f)
  host.readFile = (f) => paths[f] ?? readFile(f)
  host.getSourceFile = (f, languageVersion, ...rest) =>
    f in paths
      ? ts.createSourceFile(f, paths[f] ?? '', languageVersion, true)
      : getSourceFile(f, languageVersion, ...rest)
  const declarations: Record<string, string> = {}
  host.writeFile = (f, t) => {
    declarations[f.slice(work.length + 1)] = t
  }
  const program = ts.createProgram(Object.keys(paths), options, host)
  if (emit) program.emit(undefined, undefined, undefined, true)
  // Program-wide: the package's own declarations are checked too.
  const diagnostics = [
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
    ...program.getDeclarationDiagnostics(),
  ].map(
    (d) =>
      `${d.file ? d.file.fileName.slice(work.length + 1) : ''} TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
  )
  return { diagnostics, declarations }
}

describe(
  'declaration emit for a consumer of the built package',
  {
    timeout: 120_000,
  },
  () => {
    beforeAll(() => {
      work = mkdtempSync(join(tmpdir(), 'ground-types-emit-'))
      const pkg = join(work, 'node_modules/@lhellemons/ground-types')
      mkdirSync(pkg, { recursive: true })
      cpSync(join(root, 'package.json'), join(pkg, 'package.json'))
      execFileSync(
        process.execPath,
        [tsc, '-p', 'tsconfig.build.json', '--outDir', join(pkg, 'dist')],
        { cwd: root, stdio: 'pipe' },
      )
      writeFileSync(join(work, 'package.json'), '{"type":"module"}')
    })
    afterAll(() => {
      if (work) rmSync(work, { recursive: true, force: true })
    })

    it('cannot serialize a bare chain of three or more steps (known limit)', () => {
      // Each step repeats the written-out default error arm, so the type grows
      // past what declaration emit prints. `--noEmit` passes.
      const chains = `
import { result } from '@lhellemons/ground-types/result'
export const chain3 = <T>(p: Promise<T>) =>
  p
    .then(result)
    .then((x) => result(x))
    .then((x) => result(x))
export const map4 = <T>(xs: T[]) =>
  xs.map(result).map(result).map(result).map(result)
`
      const { diagnostics } = compile({ 'chains.ts': chains }, true)
      expect(diagnostics).toHaveLength(2)
      for (const d of diagnostics) expect(d).toContain('TS7056')
    })

    it('emits a deep chain with an annotated return type or a named first type argument', () => {
      const migrated = `
import { result } from '@lhellemons/ground-types/result'
import type { Result } from '@lhellemons/ground-types/result'
export const chainAnnotated = <T>(
  p: Promise<T>,
): Promise<Result<Exclude<T, Error>, Error>> =>
  p
    .then(result)
    .then((x) => result(x))
    .then((x) => result(x))
export const chainNamed = <T>(p: Promise<T>) =>
  p
    .then(result<unknown>)
    .then((x) => result(x))
    .then((x) => result(x))
export const mapAnnotated = <T>(xs: T[]): Result<Exclude<T, Error>, Error>[] =>
  xs.map(result).map(result).map(result).map(result)
export const mapNamed = <T>(xs: T[]) =>
  xs.map(result<unknown>).map(result).map(result).map(result)
`
      const emitted = compile({ 'migrated.ts': migrated }, true)
      expect(emitted.diagnostics).toEqual([])
      const declarations = emitted.declarations['migrated.d.ts'] ?? ''
      expect(declarations).toContain('mapNamed')
      expect(
        compile({ 'migrated.d.ts': declarations }, false).diagnostics,
      ).toEqual([])
    })

    it('emits, and the emitted declarations check and carry both arms, for generic wrappers of result', () => {
      const emitted = compile({ 'consumer.ts': consumer }, true)
      expect(emitted.diagnostics).toEqual([])
      const declarations = emitted.declarations['consumer.d.ts']
      expect(declarations).toContain('lift')
      expect(declarations).toContain('explicit')
      const checked = compile(
        {
          'consumer.d.ts': declarations ?? '',
          'downstream.ts': downstream,
        },
        false,
      )
      expect(checked.diagnostics).toEqual([])
    })
  },
)
