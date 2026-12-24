import fs from 'node:fs';
import path from 'node:path';

/**
 * Makes `fs[method]` throw for the file called `name`: the destination of a rename, the path of a removal.
 * A stand-in for a locked or read-only file that behaves the same on every platform. Returns the undo.
 */
export function failOn(t, method, name) {
  const original = fs[method];
  const mock = t.mock.method(fs, method, (...args) => {
    const file = method === 'renameSync' ? args[1] : args[0];
    if (path.basename(String(file)) === name) throw new Error('boom');
    return original.apply(fs, args);
  });
  return () => mock.mock.restore();
}
