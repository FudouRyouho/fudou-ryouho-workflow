import test from 'node:test';
import assert from 'node:assert/strict';
import { SSH_BASE, SSH_ISOLATED } from '../src/ssh-options.js';
import { sshOptions } from '../src/status-common.js';
import { remoteArgs } from '../src/engram-launcher.js';

test('every ssh call shares one base; status probes add isolation from ambient channels', () => {
  assert.deepEqual(SSH_BASE, ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=8']);
  assert.deepEqual(SSH_ISOLATED, [...SSH_BASE, '-o', 'ControlPath=none', '-o', 'IdentityAgent=none']);
  assert.deepEqual(sshOptions, SSH_ISOLATED);
  const config = { values: { host: 'user@host', hubHome: '/home/user' }, engram: { remoteBinary: '/opt/engram' } };
  const args = remoteArgs(config, 'study');
  assert.deepEqual(args.slice(0, SSH_BASE.length), SSH_BASE);
  assert.equal(args.includes('IdentityAgent=none'), false);
  assert.equal(args[SSH_BASE.length], 'user@host');
});
