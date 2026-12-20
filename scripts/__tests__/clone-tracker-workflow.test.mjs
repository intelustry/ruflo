import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const workflow = readFileSync(new URL('../../.github/workflows/clone-tracker.yml', import.meta.url), 'utf8');
const gate = workflow.match(/- name: Check traffic token\n([\s\S]*?)(?=\n      - name:)/)?.[1];
assert.ok(gate);
const command = gate.match(/        run: \|\n((?:          .*\n)+)/)?.[1]
  .replace(/^          /gm, '');
assert.ok(command);

for (const [repository, event, token, enabled] of [
  ['intelustry/ruflo', 'schedule', '', false],
  ['intelustry/ruflo', 'push', '', false],
  ['intelustry/ruflo', 'schedule', 'configured', true],
  ['intelustry/ruflo', 'workflow_dispatch', '', true],
  ['ruvnet/ruflo', 'schedule', '', true],
]) {
  test(`credential gate: ${repository} ${event}, token ${token ? 'set' : 'absent'}`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'clone-tracker-'));
    try {
      const output = join(dir, 'output');
      const result = spawnSync('bash', ['-e', '-c', command], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_REPOSITORY: repository, GITHUB_EVENT_NAME: event, TRAFFIC_TOKEN: token, GITHUB_OUTPUT: output },
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(readFileSync(output, 'utf8').trim(), `enabled=${enabled}`);
      if (!enabled) assert.match(result.stdout, /Skipping fork clone tracker/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('all snapshot steps require the credential gate', () => {
  for (const name of ['Install root deps (for @ruvector/rvf binding)', 'Run clone tracker', 'Show resulting artifacts', 'Commit + push snapshot']) {
    const step = workflow.split(`- name: ${name}\n`)[1]?.split('\n      - name:')[0];
    assert.ok(step, name);
    assert.match(step, /if: steps\.traffic\.outputs\.enabled == 'true'/);
  }
});

test('configured tokens reach the tracker and tracker errors remain fatal', () => {
  assert.ok(gate.includes('TRAFFIC_TOKEN: ${{ secrets.TRAFFIC_TOKEN }}'));
  const tracker = workflow.split('- name: Run clone tracker\n')[1].split('\n      - name:')[0];
  assert.ok(tracker.includes('GH_TOKEN: ${{ secrets.TRAFFIC_TOKEN || secrets.GITHUB_TOKEN }}'));
  assert.doesNotMatch(tracker, /continue-on-error/);
});
