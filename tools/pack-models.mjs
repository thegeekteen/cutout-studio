// node pack-models.mjs <output folder> <file>...
// Cuts the models, and the program that runs them, into parts that free web hosts accept, with a list.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const PART = 24 * 1024 * 1024 // Cloudflare Pages takes files up to 25 MB
const [out, ...files] = process.argv.slice(2)
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const list = {}
for (const f of files.sort()) {
  const data = readFileSync(f)
  const parts = []
  for (let at = 0; at < data.length; at += PART) {
    const piece = data.subarray(at, at + PART)
    const sha256 = createHash('sha256').update(piece).digest('hex')
    const file = `${basename(f)}.${sha256.slice(0, 12)}` // new content gets a new name, so browsers may keep it for ever
    writeFileSync(join(out, file), piece)
    parts.push({ file, size: piece.length, sha256 })
  }
  list[basename(f)] = { size: data.length, parts }
  console.log(`${basename(f)}: ${(data.length / 1e6).toFixed(1)} MB in ${parts.length}`)
}
writeFileSync(join(out, 'models.json'), JSON.stringify(list, null, 1))
