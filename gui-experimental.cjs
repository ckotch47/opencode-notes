/**
 * opencode-notes — project notes in `.memory/notes`, for OpenCode Desktop.
 *
 * The panel reads and writes plain Markdown files in the project, so the agent
 * can use its normal file tools on the same notes.
 */

const { Command, Ipc, MenuItem, Panel, Plugin } = require("@opencode/plugin/gui")
const { Schema } = require("effect")
const { createSignal, onCleanup } = require("solid-js")

const NOTES_RELATIVE = [".memory", "notes"]

/** main <-> window bridge. Every payload is JSON because the bridge needs one schema. */
function notesToken(ctx) {
  return Ipc.define({
    id: `${ctx.id}.notes`,
    methods: {
      list: { input: Schema.String, output: Schema.String },
      read: { input: Schema.String, output: Schema.String },
      write: { input: Schema.String, output: Schema.String },
      create: { input: Schema.String, output: Schema.String },
      remove: { input: Schema.String, output: Schema.String },
      watch: { input: Schema.String, output: Schema.String },
    },
    events: { changed: Schema.String },
  })
}

/* ------------------------------------------------------------------ main */

function notesPath(projectDir, file) {
  const path = require("node:path")
  if (typeof projectDir !== "string" || !path.isAbsolute(projectDir)) {
    throw new Error("project directory must be absolute")
  }
  const base = path.join(projectDir, ...NOTES_RELATIVE)
  const name = String(file || "")
  if (!name || name !== path.basename(name) || !name.endsWith(".md")) {
    throw new Error("invalid note name")
  }
  const full = path.join(base, name)
  const relative = path.relative(base, full)
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("note is outside the notes directory")
  }
  return full
}

function notesDir(projectDir) {
  const path = require("node:path")
  if (typeof projectDir !== "string" || !path.isAbsolute(projectDir)) {
    throw new Error("project directory must be absolute")
  }
  return path.join(projectDir, ...NOTES_RELATIVE)
}

function noteTitle(content, file) {
  const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (frontmatter) {
    const line = frontmatter[1].match(/^title:\s*(.+)$/m)
    if (line) {
      const value = line[1].trim()
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        return value.slice(1, -1)
      }
      return value
    }
  }
  const heading = content.match(/^#\s+(.+)$/m)
  if (heading) return heading[1].trim()
  return file.replace(/\.md$/i, "")
}

function slugify(title) {
  const slug = String(title || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
  return slug || "note"
}

function stamp(date) {
  const pad = (value) => String(value).padStart(2, "0")
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

function listNotes(projectDir) {
  const fs = require("node:fs")
  const path = require("node:path")
  const dir = notesDir(projectDir)
  fs.mkdirSync(dir, { recursive: true })
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => {
      const full = path.join(dir, entry.name)
      const stat = fs.statSync(full)
      const content = fs.readFileSync(full, "utf8")
      return {
        file: entry.name,
        title: noteTitle(content, entry.name),
        updated: stat.mtimeMs,
        size: stat.size,
      }
    })
    .sort((left, right) => right.updated - left.updated)
}

function createNote(projectDir, title) {
  const fs = require("node:fs")
  const path = require("node:path")
  const dir = notesDir(projectDir)
  fs.mkdirSync(dir, { recursive: true })
  const clean = String(title || "").trim() || "Note"
  const now = new Date()
  const base = `${stamp(now)}-${slugify(clean)}`
  let file = `${base}.md`
  let counter = 1
  while (fs.existsSync(path.join(dir, file))) {
    counter += 1
    file = `${base}-${counter}.md`
  }
  const iso = now.toISOString()
  const content = `---\ntitle: ${JSON.stringify(clean)}\ncreated: ${iso}\nupdated: ${iso}\ntags: []\n---\n\n# ${clean}\n`
  fs.writeFileSync(path.join(dir, file), content, "utf8")
  return { file, title: clean }
}

/* ------------------------------------------------------------------ i18n */

const i18n = {
  en: {
    "panel.title": "Notes",
    "command.title": "Open Notes",
    "command.description": "Project notes in .memory/notes",
    "search.placeholder": "Search notes",
    "state.loading": "Loading notes…",
    "state.empty": "No notes yet",
    "state.noMatch": "Nothing matches",
    "state.select": "Select a note or create one",
    "state.error": "Could not read the notes",
    "new.title": "New note",
    "new.prompt": "Note title",
    "save": "Save",
    "attach": "To prompt",
    "attach.title": "Attach the note to the current prompt",
    "attach.failed": "Could not attach the note",
    "delete": "Delete",
    "delete.title": "Delete note?",
    "delete.confirm": "Delete “{{title}}”? This cannot be undone.",
    "refresh": "Refresh",
    "status.saved": "Saved",
    "status.unsaved": "Unsaved",
    "status.readOnly": "Read only",
    "toast.failed": "Could not save the note",
  },
  ru: {
    "panel.title": "Заметки",
    "command.title": "Открыть заметки",
    "command.description": "Заметки проекта в .memory/notes",
    "search.placeholder": "Поиск заметок",
    "state.loading": "Загружаю заметки…",
    "state.empty": "Заметок пока нет",
    "state.noMatch": "Ничего не найдено",
    "state.select": "Выберите заметку или создайте новую",
    "state.error": "Не удалось прочитать заметки",
    "new.title": "Новая заметка",
    "new.prompt": "Название заметки",
    "save": "Сохранить",
    "attach": "В промпт",
    "attach.title": "Прикрепить заметку к текущему промпту",
    "attach.failed": "Не удалось прикрепить заметку",
    "delete": "Удалить",
    "delete.title": "Удалить заметку?",
    "delete.confirm": "Удалить «{{title}}»? Это нельзя отменить.",
    "refresh": "Обновить",
    "status.saved": "Сохранено",
    "status.unsaved": "Не сохранено",
    "status.readOnly": "Только чтение",
    "toast.failed": "Не удалось сохранить заметку",
  },
}

/* -------------------------------------------------------------------- ui */

function el(tag, props, ...children) {
  const node = document.createElement(tag)
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null) continue
      if (key === "class") node.className = value
      else if (key === "text") node.textContent = value
      else if (key === "style") node.style.cssText = value
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value)
      else node.setAttribute(key, value)
    }
  }
  for (const child of children.flat(4)) {
    if (child === undefined || child === null || child === false) continue
    node.append(child)
  }
  return node
}

function fmtUpdated(ctx, value) {
  if (!value) return ""
  try {
    return new Intl.DateTimeFormat(ctx.locale.locale(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value))
  } catch {
    return new Date(value).toISOString().slice(0, 16).replace("T", " ")
  }
}

function relativePath(base, target) {
  const from = String(base || "").replace(/\\/g, "/").split("/").filter(Boolean)
  const to = String(target || "").replace(/\\/g, "/").split("/").filter(Boolean)
  let index = 0
  while (index < from.length && index < to.length && from[index] === to[index]) index += 1
  return [...Array(from.length - index).fill(".."), ...to.slice(index)].join("/")
}

function renderPanel(ctx, props) {
  const t = ctx.t
  const notes = ctx.main(notesToken(ctx))
  const projectDir = (props.session.project && props.session.project.worktree) || props.session.directory
  const screen = props.screen || (ctx.screen && ctx.screen.current())
  const composer = screen && screen.composer

  const [items, setItems] = createSignal([])
  const [selected, setSelected] = createSignal(undefined)
  const [query, setQuery] = createSignal("")
  const [status, setStatus] = createSignal("")
  const [error, setError] = createSignal("")
  let dirty = false
  let loading = true

  const setStatusText = (text) => {
    setStatus(text)
    statusEl.textContent = text || ""
    statusEl.style.color = text === t("status.unsaved") ? "var(--v2-state-fg-warning)" : "var(--v2-text-text-faint)"
  }

  const listEl = el("div", { class: "min-h-0 overflow-y-auto border-b border-v2-border-border-base", style: "max-height: 35%;" })
  const statusEl = el("div", { class: "min-w-0 flex-1 truncate text-[11px] text-v2-text-text-faint" })
  const hintEl = el("div", { class: "flex min-h-0 flex-1 items-center justify-center px-4 text-center text-[12px] text-v2-text-text-faint", text: t("state.select") })
  const textarea = el("textarea", {
    class: "min-h-0 flex-1 w-full resize-none border-0 bg-transparent p-3 font-mono text-[12px] leading-5 text-v2-text-text-base outline-none",
    spellcheck: "false",
    placeholder: t("state.select"),
    style: "display: none;",
  })

  const saveButton = el(
    "button",
    {
      type: "button",
      class: "rounded-[6px] border border-v2-border-border-base px-2 py-1 text-[12px] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover",
      onclick: () => void save(),
    },
    el("span", { text: t("save") }),
  )
  const attachButton = el(
    "button",
    {
      type: "button",
      class: "rounded-[6px] border border-v2-border-border-base px-2 py-1 text-[12px] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover",
      title: t("attach.title"),
      onclick: () => void attachToPrompt(),
    },
    el("span", { text: t("attach") }),
  )
  const deleteButton = el(
    "button",
    {
      type: "button",
      class: "rounded-[6px] px-2 py-1 text-[12px] text-v2-text-text-danger hover:bg-v2-overlay-simple-overlay-hover",
      onclick: () => void removeSelected(),
    },
    el("span", { text: t("delete") }),
  )
  saveButton.style.display = "none"
  attachButton.style.display = "none"
  deleteButton.style.display = "none"

  const editor = el(
    "div",
    { class: "flex min-h-0 flex-1 flex-col" },
    textarea,
    hintEl,
    el("div", { class: "flex shrink-0 items-center gap-2 border-t border-v2-border-border-base px-2 py-1.5" }, statusEl, attachButton, saveButton, deleteButton),
  )

  const updateEditor = () => {
    const file = selected()
    const has = Boolean(file)
    textarea.style.display = has ? "block" : "none"
    hintEl.style.display = has ? "none" : "flex"
    saveButton.style.display = has ? "block" : "none"
    attachButton.style.display = has ? "block" : "none"
    deleteButton.style.display = has ? "block" : "none"
  }

  const renderList = () => {
    const q = query().trim().toLowerCase()
    const all = items()
    const visible = q ? all.filter((item) => item.title.toLowerCase().includes(q) || item.file.toLowerCase().includes(q)) : all
    listEl.replaceChildren()
    if (loading) {
      listEl.append(el("div", { class: "px-3 py-2 text-[12px] text-v2-text-text-faint", text: t("state.loading") }))
      return
    }
    if (error()) {
      listEl.append(el("div", { class: "px-3 py-2 text-[12px] text-v2-text-text-danger", text: error() }))
      return
    }
    if (!visible.length) {
      listEl.append(el("div", { class: "px-3 py-2 text-[12px] text-v2-text-text-faint", text: all.length ? t("state.noMatch") : t("state.empty") }))
      return
    }
    for (const item of visible) {
      const active = item.file === selected()
      const row = el(
        "button",
        {
          type: "button",
          class: `flex w-full flex-col items-start gap-0.5 rounded-[6px] px-2 py-1.5 text-left ${active ? "bg-v2-overlay-simple-overlay-hover" : "hover:bg-v2-overlay-simple-overlay-hover"}`,
          onclick: () => void show(item.file),
        },
        el("span", { class: "w-full truncate text-[13px] text-v2-text-text-base", text: item.title }),
        el("span", { class: "text-[10px] text-v2-text-text-faint", text: fmtUpdated(ctx, item.updated) }),
      )
      listEl.append(row)
    }
  }

  const loadList = async () => {
    loading = true
    renderList()
    try {
      const raw = await notes.list(projectDir)
      setItems(JSON.parse(raw))
      setError("")
    } catch (cause) {
      setError(cause && cause.message ? String(cause.message) : String(cause))
    }
    loading = false
    renderList()
  }

  const show = async (file) => {
    try {
      const raw = await notes.read(JSON.stringify({ projectDir, file }))
      setSelected(file)
      textarea.value = raw
      dirty = false
      setStatusText(t("status.saved"))
      updateEditor()
      renderList()
    } catch (cause) {
      ctx.toast.show({ title: t("state.error"), description: String(cause && cause.message ? cause.message : cause), variant: "error" })
    }
  }

  const save = async () => {
    const file = selected()
    if (!file) return false
    try {
      await notes.write(JSON.stringify({ projectDir, file, content: textarea.value }))
      dirty = false
      setStatusText(t("status.saved"))
      await loadList()
      return true
    } catch (cause) {
      ctx.toast.show({ title: t("toast.failed"), description: String(cause && cause.message ? cause.message : cause), variant: "error" })
      return false
    }
  }

  const attachToPrompt = async () => {
    const file = selected()
    if (!file) return
    if (dirty) {
      const saved = await save()
      if (!saved) return
    }
    if (!composer || !projectDir) {
      ctx.toast.show({ title: t("attach.failed"), description: t("state.select"), variant: "error" })
      return
    }
    const base = props.session.directory || projectDir
    const target = `${projectDir}/.memory/notes/${file}`
    composer.attach({ type: "file", path: relativePath(base, target) })
    composer.focus()
  }

  const create = async () => {
    const title = await ctx.dialogs.prompt({ title: t("new.title"), placeholder: t("new.prompt") })
    if (!title || !title.trim()) return
    try {
      const raw = await notes.create(JSON.stringify({ projectDir, title }))
      const created = JSON.parse(raw)
      await loadList()
      await show(created.file)
    } catch (cause) {
      ctx.toast.show({ title: t("toast.failed"), description: String(cause && cause.message ? cause.message : cause), variant: "error" })
    }
  }

  const removeSelected = async () => {
    const file = selected()
    if (!file) return
    const item = items().find((entry) => entry.file === file)
    const confirmed = await ctx.dialogs.confirm({
      title: t("delete.title"),
      description: t("delete.confirm", { title: (item && item.title) || file }),
      confirm: t("delete"),
      danger: true,
    })
    if (!confirmed) return
    try {
      await notes.remove(JSON.stringify({ projectDir, file }))
      setSelected(undefined)
      textarea.value = ""
      dirty = false
      setStatusText("")
      updateEditor()
      await loadList()
    } catch (cause) {
      ctx.toast.show({ title: t("toast.failed"), description: String(cause && cause.message ? cause.message : cause), variant: "error" })
    }
  }

  textarea.addEventListener("input", () => {
    dirty = true
    setStatusText(t("status.unsaved"))
  })
  textarea.addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") return
    event.preventDefault()
    void save()
  })

  const search = el("input", {
    class: "h-7 w-full rounded-[6px] bg-v2-overlay-simple-overlay-hover px-2 text-[12px] text-v2-text-text-base placeholder:text-v2-text-text-faint focus:outline-none",
    placeholder: t("search.placeholder"),
    spellcheck: "false",
  })
  search.addEventListener("input", () => {
    setQuery(search.value)
    renderList()
  })

  const iconButton = (label, text, onClick) =>
    el(
      "button",
      {
        type: "button",
        class: "flex size-6 shrink-0 items-center justify-center rounded-[6px] text-v2-icon-icon-muted hover:bg-v2-overlay-simple-overlay-hover",
        title: label,
        "aria-label": label,
        onclick: onClick,
      },
      el("span", { class: "text-[14px] leading-none", text }),
    )

  const header = el(
    "div",
    { class: "flex shrink-0 flex-col gap-1.5 px-2 pb-1 pt-2" },
    el(
      "div",
      { class: "flex items-center gap-1" },
      el("div", { class: "min-w-0 flex-1 truncate px-1 text-[13px] font-medium text-v2-text-text-base", text: t("panel.title") }),
      iconButton(t("refresh"), "↻", () => void loadList()),
      iconButton(t("new.title"), "+", () => void create()),
    ),
    search,
  )

  const root = el("div", { class: "flex h-full min-h-0 flex-col", style: "background: var(--v2-background-bg-base);" }, header, listEl, editor)
  void loadList()
  void notes.watch(projectDir).catch(() => {})
  const off = typeof notes.on === "function" ? notes.on("changed", (dir) => {
    if (dir === projectDir) void loadList()
  }) : () => {}
  onCleanup(off)
  onCleanup(() => {
    if (dirty) dirty = false
  })
  updateEditor()
  setStatusText("")
  return root
}

function openNotes(ctx) {
  const session = ctx.sessions.current() || ctx.sessions.list()[0]
  if (!session) {
    ctx.toast.show({ title: ctx.t("panel.title"), description: ctx.t("state.select"), variant: "warning" })
    return
  }
  const key = `${ctx.id}:notes`
  if (!ctx.layout.side.opened(session)) ctx.layout.side.toggle(session)
  ctx.layout.open(key, session, { tab: "select" })
}

module.exports = Plugin.define({
  i18n,
  main(ctx) {
    const fs = require("node:fs")
    const path = require("node:path")
    let provider
    const watchers = new Map()

    const watch = (projectDir) => {
      const dir = notesDir(projectDir)
      fs.mkdirSync(dir, { recursive: true })
      if (watchers.has(dir)) return
      let timer
      const watcher = fs.watch(dir, { persistent: false }, () => {
        clearTimeout(timer)
        timer = setTimeout(() => {
          if (provider) provider.emit("changed", projectDir)
        }, 200)
        if (timer.unref) timer.unref()
      })
      watcher.on("error", () => {})
      watchers.set(dir, () => {
        clearTimeout(timer)
        watcher.close()
        watchers.delete(dir)
      })
    }

    provider = ctx.provide(notesToken(ctx), {
      list: (projectDir) => JSON.stringify(listNotes(projectDir)),
      read: (raw) => {
        const input = JSON.parse(raw)
        return fs.readFileSync(notesPath(input.projectDir, input.file), "utf8")
      },
      write: (raw) => {
        const input = JSON.parse(raw)
        const full = notesPath(input.projectDir, input.file)
        fs.mkdirSync(path.dirname(full), { recursive: true })
        fs.writeFileSync(full, String(input.content ?? ""), "utf8")
        return "ok"
      },
      create: (raw) => {
        const input = JSON.parse(raw)
        return JSON.stringify(createNote(input.projectDir, input.title))
      },
      remove: (raw) => {
        const input = JSON.parse(raw)
        const full = notesPath(input.projectDir, input.file)
        try {
          fs.unlinkSync(full)
        } catch (cause) {
          if (!cause || cause.code !== "ENOENT") throw cause
        }
        return "ok"
      },
      watch: (projectDir) => {
        watch(projectDir)
        return "ok"
      },
    })

    ctx.onCleanup(() => {
      for (const close of watchers.values()) close()
    })
  },
  setup(ctx) {
    ctx.add(Panel, () => ({
      id: "notes",
      region: "side",
      list: () => [{ id: "notes", title: ctx.t("panel.title") }],
      render: (props) => renderPanel(ctx, props),
    }))

    ctx.add(Command, () => ({
      id: "notes",
      title: ctx.t("command.title"),
      description: ctx.t("command.description"),
      keywords: "notes заметки memory память .memory",
      slash: { name: "notes" },
      run: () => openNotes(ctx),
    }))

    ctx.add(MenuItem, () => ({
      menu: "session.panel",
      id: "notes",
      title: ctx.t("panel.title"),
      icon: "file-document",
      run: () => openNotes(ctx),
    }))
  },
})

module.exports.default = module.exports
module.exports.__esModule = true
module.exports.__test = { renderPanel }
