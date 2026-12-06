const { createSignal, onCleanup } = require("solid-js")
const { el } = require("../shared/dom.cjs")
const { notesToken } = require("../entities/notes/storage.cjs")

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
    "editor.label": "Note content",
    "state.error": "Could not read the notes",
    "new.title": "New note",
    "new.prompt": "Note title",
    "save": "Save",
    "attach": "To prompt",
    "attach.title": "Insert the note path into the current prompt",
    "attach.failed": "Could not attach the note",
    "delete": "Delete",
    "delete.title": "Delete note?",
    "delete.confirm": "Delete “{{title}}”? This cannot be undone.",
    "refresh": "Refresh",
    "status.saved": "Saved",
    "status.unsaved": "Unsaved",
    "status.readOnly": "Read only",
    "toast.failed": "Could not save the note",
    "conflict.modified": "This note changed outside the editor. Reload the external version or save your text as a separate note.",
    "conflict.deleted": "This note was deleted outside the editor. Reload to clear the editor or save your text as a separate note.",
    "conflict.reload": "Reload external version",
    "conflict.saveCopy": "Save as separate note",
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
    "editor.label": "Содержимое заметки",
    "state.error": "Не удалось прочитать заметки",
    "new.title": "Новая заметка",
    "new.prompt": "Название заметки",
    "save": "Сохранить",
    "attach": "В промпт",
    "attach.title": "Вставить путь заметки в текущий промпт",
    "attach.failed": "Не удалось прикрепить заметку",
    "delete": "Удалить",
    "delete.title": "Удалить заметку?",
    "delete.confirm": "Удалить «{{title}}»? Это нельзя отменить.",
    "refresh": "Обновить",
    "status.saved": "Сохранено",
    "status.unsaved": "Не сохранено",
    "status.readOnly": "Только чтение",
    "toast.failed": "Не удалось сохранить заметку",
    "conflict.modified": "Заметка изменилась вне редактора. Загрузите внешнюю версию или сохраните свой текст отдельной заметкой.",
    "conflict.deleted": "Заметка удалена вне редактора. Перезагрузите, чтобы очистить редактор, или сохраните свой текст отдельной заметкой.",
    "conflict.reload": "Загрузить внешнюю версию",
    "conflict.saveCopy": "Сохранить отдельной заметкой",
  },
}

/* -------------------------------------------------------------------- ui */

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
  let baselineVersion
  let conflictKind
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
    class: "min-h-0 flex-1 w-full resize-none border-0 bg-transparent p-3 font-mono text-[12px] leading-5 text-v2-text-text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus",
    spellcheck: "false",
    "aria-label": t("editor.label"),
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
  const reloadButton = el("button", {
    type: "button",
    class: "rounded-[6px] border border-v2-border-border-base px-2 py-1 text-[12px]",
    onclick: () => void reloadConflict(),
  }, el("span", { text: t("conflict.reload") }))
  reloadButton.style.display = "none"
  const saveCopyButton = el("button", {
    type: "button",
    class: "rounded-[6px] border border-v2-border-border-base px-2 py-1 text-[12px]",
    onclick: () => void saveConflictCopy(),
  }, el("span", { text: t("conflict.saveCopy") }))
  saveCopyButton.style.display = "none"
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
    el("div", { class: "flex shrink-0 items-center gap-2 border-t border-v2-border-border-base px-2 py-1.5" }, statusEl, reloadButton, saveCopyButton, attachButton, saveButton, deleteButton),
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
    if (loading && !all.length) {
      listEl.append(el("div", { class: "px-3 py-2 text-[12px] text-v2-text-text-faint", role: "status", text: t("state.loading") }))
      return
    }
    if (error() && !all.length) {
      listEl.append(el("div", { class: "px-3 py-2 text-[12px] text-v2-text-text-danger", role: "alert", text: error() }))
      return
    }
    if (loading) listEl.append(el("div", { class: "px-3 py-1 text-[11px] text-v2-text-text-faint", role: "status", text: t("state.loading") }))
    if (error()) listEl.append(el("div", { class: "px-3 py-1 text-[11px] text-v2-text-text-danger", role: "alert", text: error() }))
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
      const note = JSON.parse(raw)
      setSelected(file)
      textarea.value = note.content
      baselineVersion = note.version
      conflictKind = undefined
      saveCopyButton.style.display = "none"
      dirty = false
      setStatusText(t("status.saved"))
      updateEditor()
      renderList()
    } catch (cause) {
      ctx.toast.show({ title: t("state.error"), description: String(cause && cause.message ? cause.message : cause), variant: "error" })
    }
  }

  const reloadConflict = async () => {
    const file = selected()
    if (!file) return
    try {
      if (conflictKind === "deleted") {
        textarea.value = ""
        baselineVersion = undefined
        setSelected(undefined)
        dirty = false
        conflictKind = undefined
        setStatusText("")
        updateEditor()
      } else {
        await show(file)
      }
      reloadButton.style.display = "none"
      saveCopyButton.style.display = "none"
    } catch (cause) {
      ctx.toast.show({ title: t("state.error"), description: String(cause), variant: "error" })
    }
  }

  const saveConflictCopy = async () => {
    const file = selected()
    if (!file || !conflictKind) return false
    try {
      const title = `${file.replace(/\.md$/i, "")} (unsaved copy)`
      const raw = await notes.create(JSON.stringify({ projectDir, title, content: textarea.value }))
      const created = JSON.parse(raw)
      dirty = false
      conflictKind = undefined
      reloadButton.style.display = "none"
      saveCopyButton.style.display = "none"
      await loadList()
      await show(created.file)
      return true
    } catch (cause) {
      ctx.toast.show({ title: t("toast.failed"), description: String(cause && cause.message ? cause.message : cause), variant: "error" })
      return false
    }
  }

  const save = async () => {
    const file = selected()
    if (!file) return false
    try {
      await notes.write(JSON.stringify({ projectDir, file, content: textarea.value, version: baselineVersion }))
      dirty = false
      conflictKind = undefined
      reloadButton.style.display = "none"
      setStatusText(t("status.saved"))
      await loadList()
      return true
    } catch (cause) {
      const message = String(cause && cause.message ? cause.message : cause)
      const conflict = /^NOTE_CONFLICT:(modified|deleted)$/.exec(message)
      if (conflict) {
        conflictKind = conflict[1]
        setStatusText(t(`conflict.${conflictKind}`))
        reloadButton.style.display = "block"
        saveCopyButton.style.display = "block"
        return false
      }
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
    composer.insert(`${relativePath(base, target)} `)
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
      baselineVersion = undefined
      conflictKind = undefined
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
    class: "h-7 w-full rounded-[6px] border border-v2-border-border-base bg-v2-background-bg-base px-2 text-[12px] text-v2-text-text-base placeholder:text-v2-text-text-faint focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus",
    placeholder: t("search.placeholder"),
    "aria-label": t("search.placeholder"),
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
        class: "flex size-8 shrink-0 items-center justify-center rounded-[6px] text-v2-icon-icon-muted hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus",
        title: label,
        "aria-label": label,
        onclick: onClick,
      },
      el("span", { class: "text-[14px] leading-none", text }),
    )

  const header = el(
    "div",
    { class: "flex shrink-0 flex-col gap-2 px-2 pb-1 pt-2" },
    el(
      "div",
      { class: "flex items-center gap-2" },
      el("div", { class: "min-w-0 flex-1 truncate px-1 text-[12px] font-medium text-v2-text-text-base", text: t("panel.title") }),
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


module.exports = { i18n, renderPanel }
