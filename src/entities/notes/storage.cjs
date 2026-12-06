const fs = require("node:fs")
const path = require("node:path")
const crypto = require("node:crypto")

const { Ipc } = require("@opencode/plugin/gui")
const { Schema } = require("effect")
const NOTES_RELATIVE = [".memory", "notes"]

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

function noteVersion(content) {
  return crypto.createHash("sha256").update(String(content)).digest("hex")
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

function createNote(projectDir, title, content) {
  const fs = require("node:fs")
  const path = require("node:path")
  const dir = notesDir(projectDir)
  fs.mkdirSync(dir, { recursive: true })
  const clean = String(title || "").trim() || "Note"
  const now = new Date()
  const base = `${stamp(now)}-${slugify(clean)}`
  const iso = now.toISOString()
  const body = content === undefined
    ? `---\ntitle: ${JSON.stringify(clean)}\ncreated: ${iso}\nupdated: ${iso}\ntags: []\n---\n\n# ${clean}\n`
    : String(content)
  // wx is the atomic collision oracle: never replace a file another process
  // created between choosing a name and opening it.
  for (let counter = 0; ; counter += 1) {
    const file = `${base}${counter ? `-${counter + 1}` : ""}.md`
    let fd
    try {
      fd = fs.openSync(notesPath(projectDir, file), "wx", 0o666)
    } catch (cause) {
      if (cause && cause.code === "EEXIST") continue
      throw cause
    }
    try {
      fs.writeFileSync(fd, body, "utf8")
    } finally {
      fs.closeSync(fd)
    }
    return { file, title: clean }
  }
}


function provideNotes(ctx) {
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
      const content = fs.readFileSync(notesPath(input.projectDir, input.file), "utf8")
      return JSON.stringify({ content, version: noteVersion(content) })
    },
    write: (raw) => {
      const input = JSON.parse(raw)
      const full = notesPath(input.projectDir, input.file)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      let current
      try {
        current = fs.readFileSync(full, "utf8")
      } catch (cause) {
        if (cause && cause.code === "ENOENT") throw new Error("NOTE_CONFLICT:deleted")
        throw cause
      }
      if (!input.version || noteVersion(current) !== input.version) throw new Error("NOTE_CONFLICT:modified")
      fs.writeFileSync(full, String(input.content ?? ""), "utf8")
      return "ok"
    },
    create: (raw) => {
      const input = JSON.parse(raw)
      return JSON.stringify(createNote(input.projectDir, input.title, input.content))
    },
    remove: (raw) => {
      const input = JSON.parse(raw)
      const full = notesPath(input.projectDir, input.file)
      try { fs.unlinkSync(full) } catch (cause) { if (!cause || cause.code !== "ENOENT") throw cause }
      return "ok"
    },
    watch: (projectDir) => { watch(projectDir); return "ok" },
  })
  ctx.onCleanup(() => { for (const close of watchers.values()) close() })
}

module.exports = { NOTES_RELATIVE, notesToken, notesPath, notesDir, noteTitle, noteVersion, slugify, stamp, listNotes, createNote, provideNotes }
