import test from 'node:test';
import assert from 'node:assert/strict';
import { stopReadingBeforeCooked } from '../src/ui-clack.js';

// A Windows console keeps every key until Enter when its mode changes during a read.
test('the keyboard stops being read before the console leaves raw mode', async () => {
  const calls = [];
  const stdin = { pause: () => calls.push('pause'), setRawMode(on) { calls.push(on); return this; } };
  stopReadingBeforeCooked(stdin);

  assert.equal(stdin.setRawMode(true), stdin);
  assert.deepEqual(calls, [true]);
  assert.equal(stdin.setRawMode(false), stdin);
  assert.deepEqual(calls, [true, 'pause']);
  await new Promise((resolve) => process.nextTick(resolve));
  assert.deepEqual(calls, [true, 'pause', false]);
});

test('an input that is not a terminal is left as it is', () => {
  const stdin = {};
  stopReadingBeforeCooked(stdin);
  assert.deepEqual(stdin, {});
});

test('entering raw mode again cancels the change that was waiting', async () => {
  const calls = [];
  const stdin = { pause() {}, setRawMode(on) { calls.push(on); } };
  stopReadingBeforeCooked(stdin);

  stdin.setRawMode(false);
  stdin.setRawMode(true);
  await new Promise((resolve) => process.nextTick(resolve));
  assert.deepEqual(calls, [true]);
});
