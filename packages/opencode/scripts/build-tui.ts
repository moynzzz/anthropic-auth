// Precompile the TUI sources through OpenTUI's Solid transform.
//
// OpenTUI >= 0.4 skips its compile-time Solid transform for source loaded from
// node_modules (where opencode installs plugins). Without a precompiled copy,
// the plugin's JSX is evaluated once at element creation and never re-renders:
// the quota sidebar freezes on its first paint ("Waiting for quota…").
//
// This compiles the TUI dependency graph file-by-file into src/tui-compiled/,
// rewriting Solid/OpenTUI imports to OpenTUI's virtual
// `opentui:runtime-module:*` ids so the compiled code binds the host process's
// single Solid/OpenTUI runtime instead of loading a second copy from this
// package. Mirrors @cortexkit/opencode-magic-context's build-tui script.
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

type TransformSolidSource = (
  code: string,
  options: {
    filename: string
    moduleName: string
    resolvePath: (specifier: string) => string | null
  },
) => Promise<string>

// The transform script is not an exported subpath of @opentui/solid, so
// resolve it relative to the package's package.json (as magic-context does).
async function loadTransformSolidSource(): Promise<TransformSolidSource> {
  const require = createRequire(import.meta.url)
  const packageJsonPath = require.resolve('@opentui/solid/package.json')
  const transformPath = join(dirname(packageJsonPath), 'scripts/solid-transform.js')
  const mod = (await import(pathToFileURL(transformPath).href)) as {
    transformSolidSource?: TransformSolidSource
  }
  if (typeof mod.transformSolidSource !== 'function') {
    throw new Error(`transformSolidSource missing in ${transformPath}`)
  }
  return mod.transformSolidSource
}

const transformSolidSource = await loadTransformSolidSource()

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const srcRoot = join(pkgRoot, 'src')
const outRoot = join(pkgRoot, 'src', 'tui-compiled')

// The TUI entry's transitive source graph. tsx files get the Solid transform;
// ts files are copied verbatim (they contain no JSX but are imported with
// TS-style ./name.js specifiers, so they must exist beside the compiled tsx).
const TSX_FILES = ['tui.tsx', 'tui/command-dialogs.tsx']
const TS_FILES = [
  'sidebar-state.ts',
  'tui-preferences.ts',
  'rpc/rpc-client.ts',
  'rpc/rpc-dir.ts',
  'rpc/port-file.ts',
  'rpc/protocol.ts',
]

// Specifiers provided by the host's runtime-module registry.
const RUNTIME_SPECIFIERS = new Set([
  '@opentui/core',
  '@opentui/core/testing',
  '@opentui/solid',
  '@opentui/solid/components',
  '@opentui/solid/jsx-runtime',
  '@opentui/solid/jsx-dev-runtime',
  'solid-js',
  'solid-js/store',
])

const runtimeModuleId = (specifier: string): string =>
  `opentui:runtime-module:${encodeURIComponent(specifier)}`

await rm(outRoot, { recursive: true, force: true })

for (const file of TSX_FILES) {
  const sourceFile = join(srcRoot, file)
  const outputFile = join(outRoot, file)
  const code = await readFile(sourceFile, 'utf8')
  const compiled = await transformSolidSource(code, {
    filename: sourceFile,
    moduleName: runtimeModuleId('@opentui/solid'),
    resolvePath: (specifier: string) =>
      RUNTIME_SPECIFIERS.has(specifier) ? runtimeModuleId(specifier) : null,
  })
  if (compiled.includes('<box') || !compiled.includes('opentui:runtime-module:')) {
    console.error(`build-tui: ${file} did not compile to host-runtime-bound output`)
    process.exit(1)
  }
  await mkdir(dirname(outputFile), { recursive: true })
  await writeFile(outputFile, compiled)
}

for (const file of TS_FILES) {
  const outputFile = join(outRoot, file)
  await mkdir(dirname(outputFile), { recursive: true })
  await copyFile(join(srcRoot, file), outputFile)
}

console.log(
  `build-tui: compiled ${TSX_FILES.length} tsx + copied ${TS_FILES.length} ts to ${relative(pkgRoot, outRoot)}`,
)
