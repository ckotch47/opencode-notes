const assert = require("node:assert")
const Module = require("node:module")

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

const plugin = require("../gui-experimental.cjs")
const messages = plugin.i18n.ru
const t = (key, params) => {
  let text = messages[key]
  if (text === undefined) return key
  for (const [name, value] of Object.entries(params || {})) text = text.replaceAll(`{{${name}}}`, String(value))
  return text
}

const client = {
  list: async () => JSON.stringify([{ file: "alpha.md", title: "Alpha note", updated: Date.now() }]),
  read: async () => "# Alpha\n",
  write: async () => "ok",
  create: async () => JSON.stringify({ file: "new.md", title: "New" }),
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
const attached = []
let focused = 0
const screen = {
  composer: {
    attach: (part) => attached.push(part),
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
  const root = plugin.__test.renderPanel(ctx, props)
  assert.ok(textOf(root).includes("Заметки"), "panel title is missing")
  await sleep(30)
  assert.ok(textOf(root).includes("Alpha note"), `note is missing: ${textOf(root)}`)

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

  const attach = clickableContaining(root, "В промпт")
  if (!attach) throw new Error("the attach button is missing")
  for (const handler of attach.listeners.click) handler()
  await sleep(20)
  assert.deepStrictEqual(attached, [{ type: "file", path: ".memory/notes/alpha.md" }])
  assert.strictEqual(focused, 1, "the composer must be focused after attaching")

  console.log("OK opencode-notes panel")
  process.exit(0)
})().catch((error) => {
  console.error("[FAIL]", error)
  process.exit(1)
})
