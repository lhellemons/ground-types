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
export const explicit = <E extends Error>(x: number | E) => result<number, E>(x)
export const mapped = <T>(xs: T[]) => xs.map(result)
export const chained = <T>(p: Promise<T>) => p.then(result)
export const lifted = (xs: number[]) => xs.map(result)
`

function compile(text: string, emit: boolean, file: string) {
  const path = join(work, file)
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
  host.fileExists = (f) => f === path || fileExists(f)
  host.readFile = (f) => (f === path ? text : readFile(f))
  host.getSourceFile = (f, languageVersion, ...rest) =>
    f === path
      ? ts.createSourceFile(f, text, languageVersion, true)
      : getSourceFile(f, languageVersion, ...rest)
  let declarations = ''
  host.writeFile = (f, t) => {
    if (f.endsWith(file.replace(/\.ts$/, '.d.ts'))) declarations = t
  }
  const program = ts.createProgram([path], options, host)
  const source = program.getSourceFile(path)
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

    it('emits, and the emitted declarations check, for generic wrappers of result', () => {
      const { diagnostics, declarations } = compile(
        consumer,
        true,
        'consumer.ts',
      )
      expect(diagnostics).toEqual([])
      expect(declarations).toContain('explicit')
      expect(compile(declarations, false, 'consumer.d.ts').diagnostics).toEqual(
        [],
      )
    })
  },
)
