// Local checkpoints.
//
// Every generation, manual edit and restore saves a snapshot of the
// project's files (capped, newest last). This is the in-browser half
// of versioning; the GitHub half (src/github.js) pushes the same
// file maps to a real repository with real history.

export function cloneFiles(files) {
  return JSON.parse(JSON.stringify(files ?? {}));
}

/**
 * Append a checkpoint unless the newest snapshot already holds
 * byte-identical files (avoids noise from no-op generations).
 * Returns a new array, capped at `cap` entries (oldest dropped).
 */
export function addSnapshot(versions, files, label, ts = Date.now(), score = null, cap = 20) {
  const list = Array.isArray(versions) ? versions : [];
  const clean = cloneFiles(files);
  const last = list[list.length - 1];
  if (last && JSON.stringify(last.files) === JSON.stringify(clean)) return list;
  const snap = {
    id: `v-${ts}-${list.length}`,
    ts,
    label: String(label ?? 'Checkpoint'),
    score,
    files: clean,
  };
  return [...list, snap].slice(-cap);
}
