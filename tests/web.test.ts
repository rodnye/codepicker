import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { existsSync } from 'fs';
import { request } from 'http';
import os from 'os';
import path from 'path';
import { startWebAgent, WebAgent } from '../src/commands/web';

const bt = '`````';
const fileBlock = (p: string, c: string) => `${bt}\n// ${p}\n${c}\n${bt}`;
const shellBlock = (command: string) =>
  `${bt}@codepicker-shell\n${JSON.stringify({ command })}\n${bt}`;

describe('web bridge', () => {
  let dir: string;
  let agent: WebAgent;

  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    dir = await mkdtemp(path.join(os.tmpdir(), 'codepicker-web-'));
    agent = await startWebAgent({ dir, yes: false, port: 0 });
  });

  afterEach(async () => {
    await agent.close();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  const call = (route: string, body?: string, headers = {}) =>
    fetch(`http://127.0.0.1:${agent.port}${route}`, {
      method: body === undefined ? 'GET' : 'POST',
      body,
      headers: { 'X-Token': agent.token, ...headers },
    });
  const state = async () => (await call('/api/state')).json();

  it('serves the page and the harness', async () => {
    const res = await call('/');
    const page = await res.text();
    const nonce = /nonce-([^']+)/.exec(
      res.headers.get('content-security-policy')!,
    )![1];
    expect(page).toContain('Copy harness');
    expect(page).toContain(`<script nonce="${nonce}">`);
    const { harness } = await (await call('/api/harness')).json();
    expect(harness).toContain('## Request');
  });

  it('rejects a bad token, a foreign origin and a foreign host', async () => {
    const doc = fileBlock('a.txt', 'a');
    const bad = await call('/api/apply', doc, { 'X-Token': 'nope' });
    expect(bad.status).toBe(401);
    const foreign = await call('/api/apply', doc, {
      Origin: 'http://evil.example',
    });
    expect(foreign.status).toBe(403);
    const status = await new Promise((resolve) => {
      request(
        { port: agent.port, path: '/', headers: { Host: 'evil.example' } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      ).end();
    });
    expect(status).toBe(403);
    expect(existsSync(path.join(dir, 'a.txt'))).toBe(false);
  });

  it('applies a response and exposes the report', async () => {
    const res = await call('/api/apply', fileBlock('a.txt', 'hello'));
    expect(res.status).toBe(202);
    await vi.waitFor(async () =>
      expect((await state()).report).toContain('created a.txt'),
    );
    expect(await readFile(path.join(dir, 'a.txt'), 'utf-8')).toBe('hello');
  });

  it('offers the sound button and counts finished runs', async () => {
    expect(await (await call('/')).text()).toContain('id="sound"');
    expect((await state()).runs).toBe(0);
    await call('/api/apply', fileBlock('a.txt', 'a'));
    await vi.waitFor(async () => expect((await state()).runs).toBe(1));
  });

  it('rejects content without blocks', async () => {
    expect((await call('/api/apply', 'hi')).status).toBe(400);
  });

  it.each([
    ['yes', true],
    ['no', false],
  ])('answering %s controls the command', async (answer, runs) => {
    await call('/api/apply', shellBlock('echo x > b.txt'));
    await vi.waitFor(async () => expect((await state()).pending).toBeDefined());
    expect(existsSync(path.join(dir, 'b.txt'))).toBe(false);

    const { id } = (await state()).pending;
    await call('/api/confirm', JSON.stringify({ id, answer }));
    await vi.waitFor(async () => expect((await state()).running).toBe(false));
    expect(existsSync(path.join(dir, 'b.txt'))).toBe(runs);
  });

  it('closes while waiting for a confirmation', async () => {
    await call('/api/apply', shellBlock('echo x > b.txt'));
    await vi.waitFor(async () => expect((await state()).pending).toBeDefined());
    await agent.close();
    expect(existsSync(path.join(dir, 'b.txt'))).toBe(false);
  });
});
