/**
 * The studio's internal permission notes (scripts/permission-notes.json) say why each piece
 * of work may be shown and what is still to confirm. They are not for visitors. Until
 * 1 January 2027 they sat beside the projects' content and so travelled inside a script that
 * any visitor could open. A build now stops if any of their words are in what it produced.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const TEXT = /\.(html|js|mjs|css|json|txt|xml|vtt|webmanifest|svg|map)$/;

/** The recognisable pieces of a note: runs of plain letters long enough not to occur by chance. */
export function internalParts(note) {
  return note.split(/[^\x20-\x7E]+|(?<=[.;:])\s+/).map((s) => s.trim()).filter((s) => s.length >= 28);
}

function* textFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) yield* textFiles(path);
    else if (TEXT.test(e.name)) yield path;
  }
}

/** Every place in `dirs` where a piece of an internal note, or a blocker number in brackets, appears. */
export function findInternalNotes(root, dirs) {
  const { notes } = JSON.parse(readFileSync(join(root, 'scripts/permission-notes.json'), 'utf8'));
  const parts = [...new Set(Object.values(notes).flatMap(internalParts))];
  const found = [];
  for (const dir of dirs) {
    for (const file of textFiles(dir)) {
      const text = readFileSync(file, 'utf8');
      const hit = parts.find((p) => text.includes(p)) ?? /\(B-\d\d(?:, B-\d\d)*\)/.exec(text)?.[0];
      if (hit) found.push(`${file.slice(root.length + 1)}: “${hit}”`);
    }
  }
  return found;
}
