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

  const baseline = JSON.parse(impl.read(JSON.stringify({ projectDir, file: created.file })))
  assert.ok(baseline.content.includes("# QA checklist"))

  const full = path.join(projectDir, ".memory", "notes", created.file)
  fs.writeFileSync(full, "external change")
  assert.throws(
    () => impl.write(JSON.stringify({ projectDir, file: created.file, content: "mine", version: baseline.version })),
    /NOTE_CONFLICT:modified/,
  )
  assert.strictEqual(fs.readFileSync(full, "utf8"), "external change", "conflict must not overwrite external content")
  assert.throws(
    () => impl.write(JSON.stringify({ projectDir, file: created.file, content: "mine" })),
    /NOTE_CONFLICT:modified/,
    "missing baseline must fail closed",
  )
  assert.throws(
    () => impl.write(JSON.stringify({ projectDir, file: created.file, content: "mine", overwrite: true })),
    /NOTE_CONFLICT:modified/,
    "overwrite flag must never bypass conflict protection",
  )
  const copied = JSON.parse(impl.create(JSON.stringify({ projectDir, title: "QA checklist copy", content: "mine" })))
  assert.notStrictEqual(copied.file, created.file)
  assert.strictEqual(fs.readFileSync(full, "utf8"), "external change")
  assert.strictEqual(fs.readFileSync(path.join(projectDir, ".memory", "notes", copied.file), "utf8"), "mine")
  const collisionCopy = JSON.parse(impl.create(JSON.stringify({ projectDir, title: "QA checklist copy", content: "second" })))
  assert.notStrictEqual(collisionCopy.file, copied.file, "same-second names must not collide")
  assert.strictEqual(fs.readFileSync(path.join(projectDir, ".memory", "notes", copied.file), "utf8"), "mine")
  const latest = JSON.parse(impl.read(JSON.stringify({ projectDir, file: created.file })))
  assert.throws(
    () => impl.write(JSON.stringify({ projectDir, file: created.file, content: "stale", version: baseline.version })),
    /NOTE_CONFLICT:modified/,
  )
  fs.unlinkSync(full)
  assert.throws(
    () => impl.write(JSON.stringify({ projectDir, file: created.file, content: "mine", version: latest.version })),
    /NOTE_CONFLICT:deleted/,
    "deletion must be detected rather than silently recreating",
  )
  assert.throws(
    () => impl.write(JSON.stringify({ projectDir, file: created.file, content: "recreated", overwrite: true })),
    /NOTE_CONFLICT:deleted/,
    "overwrite flag must not recreate a deleted path",
  )
  const recovered = JSON.parse(impl.create(JSON.stringify({ projectDir, title: "Recovered", content: "recreated" })))
  assert.ok(!fs.existsSync(full), "saving a recovery note must not recreate the deleted original")
  assert.strictEqual(fs.readFileSync(path.join(projectDir, ".memory", "notes", recovered.file), "utf8"), "recreated")

  let rejected = false
  try {
    impl.read(JSON.stringify({ projectDir, file: "../escape.md" }))
  } catch {
    rejected = true
  }
  assert.ok(rejected, "path traversal must be rejected")

  impl.remove(JSON.stringify({ projectDir, file: created.file }))
  impl.remove(JSON.stringify({ projectDir, file: copied.file }))
  impl.remove(JSON.stringify({ projectDir, file: collisionCopy.file }))
  impl.remove(JSON.stringify({ projectDir, file: recovered.file }))
  assert.strictEqual(JSON.parse(impl.list(projectDir)).length, 0)

  console.log("OK opencode-notes file bridge")
} finally {
  fs.rmSync(projectDir, { recursive: true, force: true })
}
