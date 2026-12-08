import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ApiClientError, api, clearOffline, isConnectionError, saveGameDraft, sendQueued, type GameDraft, type QueuedAnswer } from '../lib/client';
import type { PlatformData, Submission } from '../lib/types';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const failure = async (run: Promise<unknown>) => run.then(() => assert.fail('deveria falhar'), error => error);

test('a server page that is not JSON becomes a clear connection problem', async () => {
  globalThis.fetch = async () => new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } });
  const error = await failure(api());
  assert.ok(error instanceof ApiClientError); assert.equal(error.status, 502);
  assert.doesNotMatch(error.message, /JSON|token|Unexpected/i);
  assert.equal(isConnectionError(error), true);
});
test('a school network sign-in page with status 200 is not taken as data', async () => {
  globalThis.fetch = async () => new Response('<html>Aceite os termos do Wi-Fi</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  assert.equal(isConnectionError(await failure(api())), true);
});
test('a server that never answers is abandoned', async () => {
  globalThis.fetch = (_input, init) => new Promise((_, reject) => { init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)); });
  const error = await failure(api(undefined, { timeoutMs: 20 }));
  assert.equal(isConnectionError(error), true); assert.match((error as Error).message, /internet|conex/i);
});
test('a lost connection is a connection problem; a refused request is not', async () => {
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  const lost = await failure(api()); assert.equal(isConnectionError(lost), true); assert.doesNotMatch((lost as Error).message, /Failed to fetch/);
  globalThis.fetch = async () => reply({ ok: false, error: 'Entre na sua conta.', code: 'UNAUTHENTICATED' }, 401);
  const refused = await failure(api()); assert.equal(isConnectionError(refused), false); assert.equal((refused as ApiClientError).code, 'UNAUTHENTICATED'); assert.equal((refused as ApiClientError).status, 401);
});

const item = (id: string, createdAt: string): QueuedAnswer => ({ id, owner: 'school:child', createdAt, action: { action: 'submit', submissionId: id, activityId: 'a1', answers: {}, durationSeconds: 1 } });
async function run(items: QueuedAnswer[], answer: (id: string) => Error | null) {
  const sent: string[] = [], removed: string[] = [];
  const outcome = await sendQueued(items, { send: async queued => { sent.push(queued.id); const error = answer(queued.id); if (error) throw error; }, remove: async id => { removed.push(id); } });
  return { sent, removed, outcome };
}
test('saved answers are sent in the order the child did them', async () => {
  const { sent, removed, outcome } = await run([item('b', '2026-09-16T12:00:02Z'), item('c', '2026-09-16T12:00:03Z'), item('a', '2026-09-16T12:00:01Z')], () => null);
  assert.deepEqual(sent, ['a', 'b', 'c']); assert.deepEqual(removed, ['a', 'b', 'c']); assert.deepEqual(outcome, { sent: 3, refused: 0, stopped: false });
});
test('one answer the school can no longer accept does not hold back the others', async () => {
  for (const status of [400, 404, 409]) {
    const { removed, outcome } = await run([item('a', '1'), item('b', '2')], id => id === 'a' ? new ApiClientError('Atividade publicada não encontrada.', 'NOT_FOUND', status) : null);
    assert.deepEqual(removed, ['a', 'b']); assert.deepEqual(outcome, { sent: 1, refused: 1, stopped: false });
  }
});
test('an answer for a step that is still locked waits without holding back the others', async () => {
  const { removed, outcome } = await run([item('a', '1'), item('b', '2')], id => id === 'a' ? new ApiClientError('Resolva o território anterior.', 'WORLD_LOCKED', 403) : null);
  assert.deepEqual(removed, ['b']); assert.deepEqual(outcome, { sent: 1, refused: 0, stopped: false });
});
test('answers are kept when the connection, the session or the server fails', async () => {
  for (const error of [new TypeError('Failed to fetch'), new ApiClientError('Sessão', 'UNAUTHENTICATED', 401), new ApiClientError('Muitas tentativas', 'RATE_LIMITED', 429), new ApiClientError('Erro', 'SERVER_ERROR', 500)]) {
    const { sent, removed, outcome } = await run([item('a', '1'), item('b', '2')], () => error);
    assert.deepEqual(sent, ['a']); assert.deepEqual(removed, []); assert.deepEqual(outcome, { sent: 0, refused: 0, stopped: true });
  }
});

const submission = (id: string) => ({ id, studentId: 's', completedAt: id }) as unknown as Submission;
const platform = (extra: Partial<PlatformData>) => ({ ok: true, data: { submissions: [], ...extra } as unknown as PlatformData });
test('new answers are joined to the ones already on this device', async () => {
  const marks: (string | null)[] = []; let next: unknown;
  globalThis.fetch = async (_input, init) => { marks.push(new Headers(init?.headers).get('X-Letria-Submissions')); return reply(next); };
  next = platform({ submissions: [submission('b'), submission('a')], submissionsVersion: 'v1' }); await api();
  next = platform({ submissions: [submission('c')], submissionsSince: 'v1', submissionsVersion: 'v2' });
  const joined = await api({ action: 'readNotifications' });
  assert.deepEqual(joined.data!.submissions.map(item => item.id), ['c', 'b', 'a']);
  next = platform({ submissions: [], submissionsSince: 'v2', submissionsVersion: 'v2' });
  assert.equal((await api()).data!.submissions.length, 3);
  next = platform({ submissions: [submission('z')], submissionsVersion: 'v9' });
  assert.deepEqual((await api()).data!.submissions.map(item => item.id), ['z']);
  assert.equal(marks[1], 'v1'); assert.equal(marks[2], 'v2'); assert.equal(marks[3], 'v2');
});

/** Smallest IndexedDB that lib/client needs. */
const stores = new Map<string, Map<string, unknown>>();
beforeEach(() => {
  stores.clear(); stores.set('cache', new Map()); stores.set('queue', new Map());
  const fire = (target: Record<string, unknown>, name: string) => setTimeout(() => (target[name] as (() => void) | undefined)?.());
  (globalThis as unknown as { indexedDB: unknown }).indexedDB = { open() {
    const request: Record<string, unknown> = {};
    request.result = { close() {}, transaction: (name: string) => {
      const rows = stores.get(name)!, tx: Record<string, unknown> = {};
      const done = (result: unknown) => { fire(tx, 'oncomplete'); return { result }; };
      tx.objectStore = () => ({
        put: (value: { id: string }, key?: string) => done(rows.set(key ?? value.id, value)), get: (key: string) => done(rows.get(key)),
        getAll: () => done([...rows.values()]), delete: (key: string) => done(rows.delete(key)), clear: () => done(rows.clear()),
      });
      return tx;
    } };
    fire(request, 'onsuccess'); return request;
  } };
});
test('leaving the account removes school data but keeps the activity that was saved to continue later', async () => {
  stores.get('cache')!.set('platform', { students: ['Alice'] });
  await saveGameDraft({ owner: 'school:child', activityId: 'a1' } as GameDraft);
  stores.get('queue')!.set('x', item('x', '1'));
  await clearOffline({ preserveQueue: true });
  assert.equal(stores.get('cache')!.has('platform'), false);
  assert.deepEqual([...stores.get('cache')!.keys()].map(key => key.startsWith('draft:')), [true]);
  assert.equal(stores.get('queue')!.size, 1);
});
