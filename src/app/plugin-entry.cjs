/**
 * opencode-notes — project notes in `.memory/notes`, for OpenCode Desktop.
 *
 * The panel reads and writes plain Markdown files in the project, so the agent
 * can use its normal file tools on the same notes.
 */

const { Command, MenuItem, Panel, Plugin } = require("@opencode/plugin/gui")
const { i18n, renderPanel } = require("../pages/notes-panel.cjs")
const { provideNotes } = require("../entities/notes/storage.cjs")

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
    provideNotes(ctx)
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
