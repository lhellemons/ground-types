import { execFile, execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import ts from 'typescript'

/**
 * A consumer of the *built* package must be able to emit its own `.d.ts`.
 * `test/declaration-emit/result.test.ts` imports the source by absolute path,
 * where TypeScript can name the module-private `internal.js`; through the
 * exports map it cannot, and a signature that mentions an internal type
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
    /* `compile` is synchronous and the tests are too, so without this the
       worker's event loop gets no turn for the whole file, and Vitest's
       worker RPC times out once that passes its 60 s window (as on CI).
       A timer turn before each test lets the pending messages through. */
    beforeEach(() => new Promise<void>((done) => setTimeout(done, 0)))

    afterAll(() => {
      if (work) rmSync(work, { recursive: true, force: true })
    })

    const header = `
import { result } from '@lhellemons/ground-types/result'
import type { Result } from '@lhellemons/ground-types/result'
`
    const arrows = (n: number) => '.then((x) => result(x))'.repeat(n)
    const maps = (n: number) => '.map(result)'.repeat(n)
    const nested = (n: number) => `${'result('.repeat(n)}x${')'.repeat(n)}`

    /* The longest chain of each shape that emits, for a plain type parameter,
       and the first that does not. */
    const shapes = [
      {
        shape: 'arrow',
        last: 3,
        namedLast: 5,
        code: (n: number) => `<T>(p: Promise<T>) => p${arrows(n)}`,
        named: (n: number) =>
          `<T>(p: Promise<T>) => p.then(result<unknown>)${arrows(n - 1)}`,
        every: (n: number) =>
          `<T>(p: Promise<T>) => p${'.then(result<unknown>)'.repeat(n)}`,
      },
      {
        shape: 'bareFirst',
        last: 3,
        namedLast: 5,
        code: (n: number) =>
          `<T>(p: Promise<T>) => p.then(result)${arrows(n - 1)}`,
        named: (n: number) =>
          `<T>(p: Promise<T>) => p.then(result<unknown>)${arrows(n - 1)}`,
        every: (n: number) =>
          `<T>(p: Promise<T>) => p.then(result<unknown>)${'.then((x) => result<unknown>(x))'.repeat(n - 1)}`,
      },
      {
        shape: 'map',
        last: 4,
        namedLast: 6,
        code: (n: number) => `<T>(xs: T[]) => xs${maps(n)}`,
        named: (n: number) =>
          `<T>(xs: T[]) => xs.map(result<unknown>)${maps(n - 1)}`,
        every: (n: number) =>
          `<T>(xs: T[]) => xs${'.map(result<unknown>)'.repeat(n)}`,
      },
      {
        shape: 'nested',
        last: 4,
        namedLast: 6,
        code: (n: number) => `<T>(x: T) => ${nested(n)}`,
        named: (n: number) =>
          `<T>(x: T) => ${'result('.repeat(n - 1)}result<unknown>(x)${')'.repeat(n - 1)}`,
        every: (n: number) =>
          `<T>(x: T) => ${'result<unknown>('.repeat(n)}x${')'.repeat(n)}`,
      },
    ]
    const emit = (name: string, expression: string) =>
      compile(
        {
          [`${name}.ts`]: `${header}export const ${name} = ${expression}\n`,
        },
        true,
      )

    describe.each(shapes)('a $shape chain', (row) => {
      const { shape, last, namedLast, code, named, every } = row

      it('emits at its last length, naming both public error-arm types', () => {
        const emitted = emit(shape, code(last))
        expect(emitted.diagnostics).toEqual([])
        const declarations = emitted.declarations[`${shape}.d.ts`] ?? ''
        expect(declarations).toContain(`const ${shape}:`)
        expect(declarations).toContain('.ErrorArmFor<')
        expect(declarations).toContain('.ErrorArmOf<')
        // The conditional behind ErrorArmOf is not written out.
        expect(declarations).not.toContain('extends string | number')
        expect(
          compile({ [`${shape}.d.ts`]: declarations }, false).diagnostics,
        ).toEqual([])
      })

      it('cannot serialize one step more (known limit)', () => {
        const { diagnostics } = emit(shape, code(last + 1))
        expect(diagnostics).toEqual([
          expect.stringContaining(`${shape}.ts TS7056`),
        ])
      })

      it('reaches two steps further when the first step names its type argument', () => {
        const emitted = emit(shape, named(namedLast))
        expect(emitted.diagnostics).toEqual([])
        const declarations = emitted.declarations[`${shape}.d.ts`] ?? ''
        expect(declarations).toContain(`const ${shape}:`)
        expect(
          compile({ [`${shape}.d.ts`]: declarations }, false).diagnostics,
        ).toEqual([])
        expect(emit(shape, named(namedLast + 1)).diagnostics).toEqual([
          expect.stringContaining(`${shape}.ts TS7056`),
        ])
      })

      it('emits at any length when every step names its type argument', () => {
        const emitted = emit(shape, every(24))
        expect(emitted.diagnostics).toEqual([])
        const declarations = emitted.declarations[`${shape}.d.ts`] ?? ''
        expect(declarations).toContain(`const ${shape}:`)
        expect(
          compile({ [`${shape}.d.ts`]: declarations }, false).diagnostics,
        ).toEqual([])
      })
    })

    /* Wider inputs reach the limit sooner. */
    const wide = [
      {
        name: 'fromResults',
        params: '<T>',
        input: 'Result<T>[]',
      },
      {
        name: 'fromUnion',
        params: '<T, U, V, W>',
        input: '(T | U | V | W)[]',
      },
    ]

    describe.each(wide)('four .map steps on $input', (w) => {
      const { name, params, input } = w
      it('cannot serialize (known limit)', () => {
        const { diagnostics } = emit(
          name,
          `${params}(xs: ${input}) => xs${maps(4)}`,
        )
        expect(diagnostics).toEqual([
          expect.stringContaining(`${name}.ts TS7056`),
        ])
      })

      it('emits once the first step names its type argument', () => {
        const emitted = emit(
          name,
          `${params}(xs: ${input}) => xs.map(result<unknown>)${maps(3)}`,
        )
        expect(emitted.diagnostics).toEqual([])
        const declarations = emitted.declarations[`${name}.d.ts`] ?? ''
        expect(declarations).toContain(`const ${name}:`)
        expect(
          compile({ [`${name}.d.ts`]: declarations }, false).diagnostics,
        ).toEqual([])
      })
    })

    describe('type checking a bare chain over a wide union, emit off', () => {
      /* Three steps over 48 type parameters reach TS2590 in seconds. The
         four-parameter chain of six steps reaches it too, but only after tens
         of seconds, too long for one synchronous compile under Vitest. */
      const names = Array.from({ length: 48 }, (_, i) => `T${String(i)}`)
      const chain = (first: string, step: string, steps = 3) => `${header}
function check<${names.join()}>(p: Promise<${names.join('|')}>) {
  return p.then(${first})${`.then((x) => ${step}(x))`.repeat(steps - 1)}
}
void check
export {}
`

      /* In a child `tsc`, awaited: a check of seconds in-process is one
         unbroken stretch of the worker, several times longer under coverage
         on a slow runner. */
      const check = (name: string, text: string) => {
        writeFileSync(join(work, name), text)
        const flags = [
          '--noEmit',
          '--strict',
          '--target',
          'es2022',
          '--module',
          'nodenext',
          '--moduleResolution',
          'nodenext',
          '--lib',
          'es2022,dom',
        ]
        return new Promise<{
          status: unknown
          stdout: string
          stderr: string
        }>((done) => {
          execFile(
            process.execPath,
            [tsc, ...flags, name],
            { cwd: work, timeout: 100_000 },
            (error, stdout, stderr) => {
              // A signal or a crash has no exit code of its own.
              const status = error === null ? 0 : (error.signal ?? error.code)
              done({ status, stdout, stderr })
            },
          )
        })
      }
      const clean = { status: 0, stdout: '', stderr: '' }

      it('checks the unnamed chain of two steps', async () => {
        const text = chain('result', 'result', 2)
        expect(await check('two.ts', text)).toEqual(clean)
      })

      it('cannot check the unnamed chain of three (known limit)', async () => {
        const text = chain('result', 'result')
        const run = await check('unnamed.ts', text)
        // 2 is tsc's exit status for diagnostics with nothing emitted.
        expect(run).toMatchObject({ status: 2, stderr: '' })
        // Every diagnostic is at the chain expression, after `  return `.
        const line = text.split('\n').findIndex((l) => l.includes('return p'))
        const chainAt = `unnamed.ts(${String(line + 1)},10): error TS2590:`
        const errors = run.stdout
          .split('\n')
          .filter((l) => l.includes('error TS'))
        expect(errors.length).toBeGreaterThan(0)
        for (const error of errors)
          expect(error.slice(0, chainAt.length)).toBe(chainAt)
      })

      it('checks once every step names its type argument', async () => {
        const text = chain('result<unknown>', 'result<unknown>')
        expect(await check('named.ts', text)).toEqual(clean)
      })
    })

    const then = 'Promise<Result<Exclude<T, Error>, Error>>'
    const list = 'Result<Exclude<T, Error>, Error>[]'
    const migrations = [
      {
        by: 'an annotated return type',
        last: 'annotatedMap6',
        code: `
export const annotated4 = <T>(p: Promise<T>): ${then} => p${arrows(4)}
export const annotated5 = <T>(p: Promise<T>): ${then} =>
  p.then(result)${arrows(4)}
export const annotatedMap6 = <T>(xs: T[]): ${list} => xs${maps(6)}
`,
      },
      {
        by: 'a named first type argument',
        last: 'namedMap6',
        code: `
export const named4 = <T>(p: Promise<T>) =>
  p.then(result<unknown>)${arrows(3)}
export const named5 = <T>(p: Promise<T>) =>
  p.then(result<unknown>)${arrows(4)}
export const namedMap6 = <T>(xs: T[]) => xs.map(result<unknown>)${maps(5)}
`,
      },
    ]

    it.each(migrations)('emits long chains with $by', ({ last, code }) => {
      const emitted = compile({ 'migrated.ts': `${header}${code}` }, true)
      expect(emitted.diagnostics).toEqual([])
      const declarations = emitted.declarations['migrated.d.ts'] ?? ''
      expect(declarations).toContain(last)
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
