import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'

/**
 * The text the compiler prints for the types a consumer of `collect` sees, in
 * hovers and in errors. `toEqualTypeOf` does not tell a type alias from the
 * type it names, so the printed text is compared here.
 */
const here = dirname(fileURLToPath(import.meta.url))
const resultEntry = resolve(here, '../../src/result/index.js')
const consumerPath = resolve(here, 'display-consumer.ts')

const consumer = `
import { collect, isFailure } from ${JSON.stringify(resultEntry)}
import type { Result } from ${JSON.stringify(resultEntry)}

class InvalidId extends Error {
  readonly kind = 'InvalidId' as const
}
class InvalidAt extends Error {
  readonly kind = 'InvalidAt' as const
}
declare const from: () => Result<string, InvalidId | InvalidAt>
declare const plain: unknown

export const object = collect({ id: from() })
export const list = collect([from()].slice())
export const tuple = collect([from(), 1])
export const indexed = collect({} as Record<string, ReturnType<typeof from>>)
export const withPlain = collect({ id: from(), x: plain })
export const built = collect({ id: from() }, ({ id }) => id)
export function narrowed() {
  if (isFailure(object)) {
    const failed = object
    return failed
  }
  return undefined
}
export const mistyped: number = object
`

function compile() {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    strict: true,
    skipLibCheck: true,
    noEmit: true,
  }
  const host = ts.createCompilerHost(options)
  const { readFile, fileExists, getSourceFile } = host
  host.fileExists = (file) => file === consumerPath || fileExists(file)
  host.readFile = (file) => (file === consumerPath ? consumer : readFile(file))
  host.getSourceFile = (file, languageVersion, ...rest) =>
    file === consumerPath
      ? ts.createSourceFile(file, consumer, languageVersion, true)
      : getSourceFile(file, languageVersion, ...rest)
  const program = ts.createProgram([consumerPath], options, host)
  const source = program.getSourceFile(consumerPath)!
  const checker = program.getTypeChecker()
  const printed: Record<string, string> = {}
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      // No enclosing node: with one, the printer expands an alias that the
      // consumer cannot name, where hovers and errors print its name.
      printed[node.name.text] = checker.typeToString(
        checker.getTypeAtLocation(node.name),
        undefined,
        ts.TypeFormatFlags.NoTruncation,
      )
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  const diagnostics = program
    .getSemanticDiagnostics(source)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
  return { printed, diagnostics }
}

describe('what a consumer reads for the types of collect', () => {
  it(
    'names the error classes, not the private helpers that compute them',
    { timeout: 30_000 },
    () => {
      const { printed, diagnostics } = compile()
      expect(printed).toMatchObject({
        object: 'Result<{ readonly id: string; }, InvalidId | InvalidAt>',
        list: 'Result<readonly string[], InvalidId | InvalidAt>',
        tuple: 'Result<readonly [string, number], InvalidId | InvalidAt>',
        indexed:
          'Result<{ readonly [x: string]: string; }, InvalidId | InvalidAt>',
        built: 'Result<string, InvalidId | InvalidAt>',
        failed: 'Failure<{ readonly id: string; }, InvalidId | InvalidAt>',
      })
      // The order of this union follows the order in which the checker meets
      // its members, so only the names are compared.
      const withPlain =
        /^Result<\{ readonly id: string; readonly x: unknown; \}, (.*)>$/.exec(
          printed.withPlain,
        )
      expect(withPlain?.[1].split(' | ').sort()).toEqual([
        'Error',
        'InvalidAt',
        'InvalidId',
      ])
      expect(
        [...Object.values(printed), ...diagnostics].join('\n'),
      ).not.toMatch(/PartError|ErrorOf|ValueOf|PlainArms|DeclaredErrors/)
      expect(diagnostics).toEqual([
        expect.stringMatching(
          /^Type 'Result<\{ readonly id: string; \}, InvalidId \| InvalidAt>' is not assignable to type 'number'\./,
        ),
      ])
    },
  )
})
