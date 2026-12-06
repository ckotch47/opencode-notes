const assert = require("node:assert")
const Module = require("node:module")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

class Node {
  constructor(tag) {
    this.tagName = tag
    this.children = []
    this.textContent = ""
    this.className = ""
    this.style = { cssText: "" }
    this.attrs = {}
    this.listeners = {}
    this.value = ""
    this.classList = {
      add: (name) => {
        if (!this.className.split(/\s+/).includes(name)) this.className = `${this.className} ${name}`.trim()
      },
      remove: (name) => {
        this.className = this.className
          .split(/\s+/)
          .filter((item) => item && item !== name)
          .join(" ")
      },
    }
  }
  append(...nodes) {
    for (const node of nodes) if (node !== undefined && node !== null) this.children.push(node)
  }
  replaceChildren(...nodes) {
    this.children = []
    this.append(...nodes)
  }
  addEventListener(type, handler) {
    if (!this.listeners[type]) this.listeners[type] = []
    this.listeners[type].push(handler)
  }
  setAttribute(name, value) {
    this.attrs[name] = value
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 100, bottom: 30, width: 100, height: 30 }
  }
  remove() {}
}

const document = {
  createElement: (tag) => new Node(tag),
  body: new Node("body"),
  activeElement: null,
  addEventListener() {},
  removeEventListener() {},
}
global.document = document

function textOf(node) {
  if (!node || typeof node === "string") return String(node || "")
  return `${node.textContent || ""}${(node.children || []).map(textOf).join("")}`
}

function walk(node, visit) {
  visit(node)
  for (const child of node && node.children ? node.children : []) {
    if (child && child.children) walk(child, visit)
  }
}

function clickableContaining(root, text) {
  let found
  walk(root, (node) => {
    if (node.listeners && node.listeners.click && textOf(node).includes(text)) found = node
  })
  return found
}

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
const messages = plugin.i18n.ru
const t = (key, params) => {
  let text = messages[key]
  if (text === undefined) return key
  for (const [name, value] of Object.entries(params || {})) text = text.replaceAll(`{{${name}}}`, String(value))
  return text
}

const client = {
  failList: false,
  conflictOnce: true,
  createFailure: false,
  createdInput: undefined,
  list: async () => {
    if (client.failList) throw new Error("temporary list failure")
    return JSON.stringify([{ file: "alpha.md", title: "Alpha note", updated: Date.now() }])
  },
  read: async () => JSON.stringify({ content: "# Alpha external\n", version: "baseline-v2" }),
  write: async (raw) => {
    const input = JSON.parse(raw)
    if (!input.overwrite && client.conflictOnce) {
      client.conflictOnce = false
      throw new Error("NOTE_CONFLICT:modified")
    }
    client.lastOverwrite = input.content
    return "ok"
  },
  create: async (raw) => {
    if (client.createFailure) throw new Error("copy creation failed")
    client.createdInput = JSON.parse(raw)
    return JSON.stringify({ file: "new.md", title: client.createdInput.title })
  },
  remove: async () => "ok",
  watch: async () => "ok",
  on: () => () => {},
}
const ctx = {
  id: "opencode-notes",
  t,
  locale: { locale: () => "ru-RU" },
  main: () => client,
  dialogs: { prompt: async () => undefined, confirm: async () => false },
  toast: { show: () => {} },
  sessions: { current: () => ({ key: "sidecar\nses", id: "ses", directory: "/tmp/project" }), list: () => [] },
  layout: { side: { opened: () => true, toggle() {} }, open() {} },
}
const inserted = []
let focused = 0
const screen = {
  composer: {
    insert: (text) => inserted.push(text),
    focus: () => {
      focused += 1
    },
  },
}
const props = {
  session: { project: { worktree: "/tmp/project" }, directory: "/tmp/project" },
  screen,
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

;(async () => {
  const storage = require("../src/entities/notes/storage.cjs")
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-notes-storage-"))
  try {
    const created = storage.createNote(temp, "Storage check")
    assert.strictEqual(storage.noteTitle(fs.readFileSync(storage.notesPath(temp, created.file), "utf8"), created.file), "Storage check")
    assert.strictEqual(storage.listNotes(temp)[0].file, created.file)
    assert.throws(() => storage.notesPath(temp, "../outside.md"), /invalid note name/)
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }

  const root = plugin.__test.renderPanel(ctx, props)
  assert.ok(textOf(root).includes("Заметки"), "panel title is missing")
  let search
  walk(root, (node) => {
    if (node.tagName === "input") search = node
  })
  assert.strictEqual(search && search.attrs["aria-label"], "Поиск заметок", "search must have a localized accessible name")
  assert.match(search.className, /h-7.*border-v2-border-border-base.*focus-visible:outline/)
  let title
  walk(root, (node) => {
    if (node.textContent === "Заметки") title = node
  })
  assert.ok(title && title.className.includes("text-[12px] font-medium"), "panel title follows compact family typography")
  let editor
  walk(root, (node) => {
    if (node.tagName === "textarea") editor = node
  })
  assert.strictEqual(editor && editor.attrs["aria-label"], "Содержимое заметки", "note editor must have an accessible name")
  await sleep(30)
  assert.ok(textOf(root).includes("Alpha note"), `note is missing: ${textOf(root)}`)
  client.failList = true
  const refresh = clickableContaining(root, "↻")
  for (const handler of refresh.listeners.click) handler()
  await sleep(20)
  assert.ok(textOf(root).includes("Alpha note"), "refresh errors must preserve the stale note list")
  assert.ok(textOf(root).includes("temporary list failure"), "refresh errors must remain visible")
  client.failList = false
  for (const handler of refresh.listeners.click) handler()
  await sleep(20)

  const row = clickableContaining(root, "Alpha note")
  if (!row) throw new Error("note row is not clickable")
  for (const handler of row.listeners.click) handler()
  await sleep(30)

  let textarea
  walk(root, (node) => {
    if (node.tagName === "textarea") textarea = node
  })
  if (!textarea) throw new Error("textarea is missing")
  assert.ok(textarea.value.includes("Alpha"), `note content was not loaded: ${textarea.value}`)
  textarea.value = "unsaved editor text"
  for (const handler of textarea.listeners.input) handler()
  const save = clickableContaining(root, "Сохранить")
  for (const handler of save.listeners.click) handler()
  await sleep(20)
  assert.strictEqual(textarea.value, "unsaved editor text", "declined overwrite must preserve unsaved editor text")
  assert.ok(textOf(root).includes("NOTE_CONFLICT") === false)
  const reload = clickableContaining(root, "Загрузить внешнюю версию")
  for (const handler of reload.listeners.click) handler()
  await sleep(20)
  assert.strictEqual(textarea.value, "# Alpha external\n", "reload action must load the external note")

  client.conflictOnce = true
  for (const handler of row.listeners.click) handler()
  await sleep(20)
  textarea.value = "unsaved editor text"
  for (const handler of textarea.listeners.input) handler()
  for (const handler of save.listeners.click) handler()
  await sleep(20)
  const saveCopy = clickableContaining(root, "Сохранить отдельной заметкой")
  assert.ok(saveCopy, "conflict must offer separate-copy action")
  for (const handler of saveCopy.listeners.click) handler()
  await sleep(20)
  assert.strictEqual(client.createdInput.content, "unsaved editor text", "copy must retain editor text")
  assert.strictEqual(client.createdInput.projectDir, "/tmp/project")
  assert.ok(!client.createdInput.title.includes("../"), "copy name must be a title, not a path")

  // A failed copy must not discard the editor buffer.
  client.conflictOnce = true
  for (const handler of row.listeners.click) handler()
  await sleep(20)
  textarea.value = "still unsaved"
  for (const handler of textarea.listeners.input) handler()
  for (const handler of save.listeners.click) handler()
  await sleep(20)
  client.createFailure = true
  const retryCopy = clickableContaining(root, "Сохранить отдельной заметкой")
  for (const handler of retryCopy.listeners.click) handler()
  await sleep(20)
  assert.strictEqual(textarea.value, "still unsaved", "failed copy must retain editor text")
  client.createFailure = false

  const attach = clickableContaining(root, "В промпт")
  if (!attach) throw new Error("the attach button is missing")
  for (const handler of attach.listeners.click) handler()
  await sleep(20)
  assert.deepStrictEqual(inserted, [".memory/notes/alpha.md "])
  assert.strictEqual(focused, 1, "the composer must be focused after inserting the path")

  console.log("OK opencode-notes panel")
  process.exit(0)
})().catch((error) => {
  console.error("[FAIL]", error)
  process.exit(1)
})
