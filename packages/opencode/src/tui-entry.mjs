// TUI plugin entry loader.
//
// OpenTUI >= 0.4 skips its compile-time Solid transform for source loaded from
// node_modules (where opencode installs plugins), which leaves src/tui.tsx
// non-reactive — the quota sidebar freezes on its first paint. The published
// plugin therefore loads a precompiled copy whose Solid/OpenTUI imports are
// rewritten to OpenTUI's virtual `opentui:runtime-module:*` ids, which the host
// resolves to its single shared Solid/OpenTUI runtime.
//
// Older hosts (OpenTUI 0.3.x) and bare Bun (dev checkouts, tests) do not
// provide that registry; there the raw TSX entry still works because the 0.3.x
// host transform (or dev-time solid deps) applies to this source path. This
// mirrors @cortexkit/opencode-magic-context.
const runtimeProbe = 'opentui:runtime-module:' + encodeURIComponent('@opentui/solid')

function isMissingRuntimeRegistry(error) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    /Cannot find|Could not resolve|Module not found|Unable to resolve/.test(message) &&
    message.includes('opentui:runtime-module:')
  )
}

let mod
try {
  await import(runtimeProbe)
} catch (error) {
  if (!isMissingRuntimeRegistry(error)) {
    console.error('anthropic-auth TUI runtime registry probe failed', error)
    throw error
  }
  mod = await import('./tui.tsx')
}

if (!mod) {
  try {
    mod = await import('./tui-compiled/tui.tsx')
  } catch (error) {
    console.error('anthropic-auth compiled TUI failed to load', error)
    throw error
  }
}

export default mod.default
