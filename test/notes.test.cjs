const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const Module = require("node:module")

const gui = {
  Plugin: { define: (definition) => definition },
  Ipc: { define: (spec) => ({ kind: "ipc", ...spec }) },
  Panel: { kind: "panel" },
  Command: { kind: "command" },
  MenuItem: { kind: "menu-item" },
}
const effect = { Schema: { String: { kind: "string" }, Boolean: { kind: "boolean" } } }
const solid = {
  createSignal: (value) => {
    let current = value
    return [() => current, (next) => (current = typeof next === "function" ? next(current) : next)]
  },
  onCleanup: () => {},
}
const loads = Module._load
Module._load = function (request, parent, isMain) {
  if (request === "@opencode/plugin/gui") return gui
  if (request === "effect") return effect
  if (request === "solid-js") return solid
  return loads.call(this, request, parent, isMain)
}

const pluginBundle = require("../gui-experimental.cjs")
const plugin = pluginBundle.default || pluginBundle
const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-notes-test-"))
let impl
plugin.main({
  id: "opencode-notes",
  provide: (token, implementation) => {
    impl = implementation
    return { emit: () => {}, changed: () => {}, dispose: () => {} }
  },
  onCleanup: () => {},
})

try {
  if (!impl) throw new Error("notes Ipc was not provided")

  const created = JSON.parse(impl.create(JSON.stringify({ projectDir, title: "QA checklist" })))
  assert.ok(created.file.endsWith(".md"))
  assert.strictEqual(created.title, "QA checklist")
  assert.ok(fs.existsSync(path.join(projectDir, ".memory", "notes", created.file)))

  const listed = JSON.parse(impl.list(projectDir))
  assert.strictEqual(listed.length, 1)
  assert.strictEqual(listed[0].title, "QA checklist")

  const read = impl.read(JSON.stringify({ projectDir, file: created.file }))
  assert.ok(read.includes("# QA checklist"))

  impl.write(JSON.stringify({ projectDir, file: created.file, content: "---\ntitle: Updated\n---\n\n# Updated\n" }))
  assert.strictEqual(JSON.parse(impl.list(projectDir))[0].title, "Updated")

  let rejected = false
  try {
    impl.read(JSON.stringify({ projectDir, file: "../escape.md" }))
  } catch {
    rejected = true
  }
  assert.ok(rejected, "path traversal must be rejected")

  impl.remove(JSON.stringify({ projectDir, file: created.file }))
  assert.strictEqual(JSON.parse(impl.list(projectDir)).length, 0)

  console.log("OK opencode-notes file bridge")
} finally {
  fs.rmSync(projectDir, { recursive: true, force: true })
}
