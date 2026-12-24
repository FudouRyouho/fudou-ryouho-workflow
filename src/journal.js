/**
 * What one run of a command has written, so a failure halfway can say what changed,
 * what did not, and how to undo it. It reports; it does not roll back.
 */
export function createJournal() {
  const expected = [];
  const done = [];
  let snapshot = null;
  let backups = 'kept';
  let failed = false;
  return {
    /** Names the writes still to come. */
    expect(names) { expected.push(...names); },
    snapshot(id) { snapshot = id; },
    /** The command is deleting the backups themselves: "deleting" first, "deleted" once they are gone. */
    backups(state) { backups = state; },
    write(name, kind, change) {
      try {
        change();
      } catch (error) {
        failed = true;
        throw new Error(`could not change ${name}: ${error.message}`, { cause: error });
      }
      done.push({ name, kind });
    },
    /** The lines to print after the error. Empty when the command stopped before writing. */
    report() {
      if (!failed && !done.length) return [];
      const lines = done.length ? ['Changed before the failure:', ...done.map((d) => `  ${d.kind}: ${d.name}`)] : backups === 'deleting' ? ['The backups were being deleted, so some of them may be gone.'] : ['Nothing was changed.'];
      const written = done.map((d) => d.name);
      const pending = new Map();
      for (const name of expected) {
        const at = written.indexOf(name);
        if (at >= 0) written.splice(at, 1);
        else pending.set(name, done.some((d) => d.name === name) ? ' (only partly)' : '');
      }
      if (pending.size) lines.push('Not changed:', ...[...pending].map(([name, note]) => `  ${name}${note}`));
      const names = (...kinds) => done.filter((d) => kinds.includes(d.kind)).map((d) => `  ${d.name}`);
      const created = names('created', 'recreated');
      if (created.length) lines.push('"restore" does not remove the files this run created:', ...created);
      for (const { name, kind } of done) if (kind === 'variable') lines.push(`"restore" does not put back the ${name}.`);
      const deleted = names('deleted');
      if (deleted.length) lines.push('"restore" does not bring back what was deleted:', ...deleted);
      if (backups === 'deleted') lines.push('The backups were deleted, so "restore" cannot undo this run.');
      else if (done.length) {
        if (backups === 'deleting') lines.push('The backups were being deleted, so part of that snapshot may be gone; "restore" checks it before writing.');
        lines.push(snapshot ? `Undo with: fudou-ryouho-workflow restore ${snapshot}` : 'No snapshot was taken, so "restore" cannot undo this run.');
      }
      return lines;
    },
  };
}
