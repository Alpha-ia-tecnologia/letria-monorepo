import type { Submission, PlatformAction, PlatformData, ApiResult, Answers, Role } from './types';
import type { Activity, Question } from './content';
import { deriveStudentProgress, type StudentProgress } from './pedagogy';

export function progressFromSubmissions(submissions: Submission[]): StudentProgress {
  return deriveStudentProgress(submissions);
}

const DB_NAME = 'letria-offline-v1';
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('cache');
      request.result.createObjectStore('queue', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function transaction<T>(store: string, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = operation(tx.objectStore(store));
    tx.oncomplete = () => { db.close(); resolve(request.result as T); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error('A gravação local foi interrompida.')); };
  });
}
export const cachePlatform = (data: PlatformData) => transaction('cache', 'readwrite', store => store.put(data, 'platform'));
export const cachedPlatform = () => transaction<PlatformData | undefined>('cache', 'readonly', store => store.get('platform'));
/** Forget the school's data on this device. Activities saved to continue later (drafts) stay. */
export const clearOffline = async (options?: { preserveQueue?: boolean }) => {
  panelCopy = undefined;
  await transaction('cache', 'readwrite', store => store.delete('platform'));
  if (!options?.preserveQueue) await transaction('queue', 'readwrite', store => store.clear());
};
export interface QueuedAnswer { id: string; owner: string; action: PlatformAction; createdAt: string }
/** Pin legacy and new offline answers to their recorded student, never the active cookie. */
export function queuedSubmissionAction(item: QueuedAnswer): Extract<PlatformAction, { action: 'submit' | 'diagnostic' }> {
  if (!item?.action || !['submit', 'diagnostic'].includes(item.action.action)) throw new Error('Somente respostas de atividades podem ser sincronizadas.');
  const parts = typeof item.owner === 'string' ? item.owner.split(':') : [];
  if (parts.length !== 2 || parts.some(part => !/^[a-zA-Z0-9_-]{1,100}$/.test(part) || part === 'null' || part === 'undefined')) {
    throw new Error('Esta resposta não está vinculada a um estudante válido.');
  }
  return { ...item.action, studentId: parts[1] } as Extract<PlatformAction, { action: 'submit' | 'diagnostic' }>;
}
export const enqueue = (item: QueuedAnswer) => transaction('queue', 'readwrite', store => store.put(item));
export const queued = () => transaction<QueuedAnswer[]>('queue', 'readonly', store => store.getAll());
export const dequeue = (id: string) => transaction('queue', 'readwrite', store => store.delete(id));
/**
 * Send saved answers in the order they were made. An answer the school can never accept (an activity
 * that was removed, for example) is dropped so it does not hold back the following ones; anything
 * that may still work later is kept.
 */
export async function sendQueued(items: QueuedAnswer[], actions: { send: (item: QueuedAnswer) => Promise<unknown>; remove: (id: string) => Promise<unknown> }) {
  const outcome = { sent: 0, refused: 0, stopped: false };
  for (const item of [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    try { await actions.send(item); outcome.sent++; }
    catch (error) {
      const status = error instanceof ApiClientError ? error.status : undefined;
      if (status === 403) continue;
      if (status !== 400 && status !== 404 && status !== 409) { outcome.stopped = true; break; }
      outcome.refused++;
    }
    await actions.remove(item.id);
  }
  return outcome;
}

/** A draft stays on this device and is isolated by signed-in account and activity. */
export interface GameDraft {
  schemaVersion: 1;
  owner: string;
  activityId: string;
  revision: string;
  index: number;
  answers: Answers;
  selected: string | string[];
  checked: boolean;
  practice: boolean;
  hint: boolean;
  submissionId: string;
  elapsedSeconds: number;
  updatedAt: string;
}
export function activityRevision(activity: Activity): string {
  // An edited published activity must not reuse answers from an older question set.
  return JSON.stringify(activity.questions.map(question => ({
    id: question.id, type: question.type, prompt: question.prompt,
    stimulus: question.stimulus, options: question.options, matches: question.matches, answer: question.answer,
  })));
}
function validSelection(question: Question, answer: unknown, complete: boolean): boolean {
  if (question.type === 'choice') {
    return typeof answer === 'string' && (question.options.includes(answer) || (!complete && answer === ''));
  }
  if (answer === '' && !complete) return true;
  if (!Array.isArray(answer) || answer.length > question.options.length) return false;
  if (question.type === 'multi') {
    return (!complete || answer.length > 0) && new Set(answer).size === answer.length
      && answer.every(item => typeof item === 'string' && question.options.includes(item));
  }
  if (complete && answer.length !== question.options.length) return false;
  const available = [...(question.type === 'match' ? question.matches ?? [] : question.options)];
  for (const item of answer) {
    if (typeof item !== 'string') return false;
    if (question.type === 'match' && item === '' && !complete) continue;
    const found = available.indexOf(item);
    if (found < 0) return false;
    available.splice(found, 1);
  }
  return true;
}
/** Readiness checks shape only; an incorrect but complete response can still be submitted. */
export function isCompleteAnswer(question: Question, answer: unknown): boolean {
  return validSelection(question, answer, true);
}
export function isCompatibleDraft(raw: unknown, owner: string, activity: Activity): raw is GameDraft {
  if (!raw || typeof raw !== 'object') return false;
  const draft = raw as Partial<GameDraft>;
  if (draft.schemaVersion !== 1 || draft.owner !== owner || draft.activityId !== activity.id
    || draft.revision !== activityRevision(activity)
    || typeof draft.index !== 'number' || !Number.isInteger(draft.index)
    || draft.index < 0 || draft.index >= activity.questions.length
    || typeof draft.checked !== 'boolean' || typeof draft.hint !== 'boolean' || typeof draft.practice !== 'boolean'
    || typeof draft.submissionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(draft.submissionId)
    || typeof draft.elapsedSeconds !== 'number' || !Number.isFinite(draft.elapsedSeconds) || draft.elapsedSeconds < 0
    || typeof draft.updatedAt !== 'string' || !Number.isFinite(Date.parse(draft.updatedAt))
    || !draft.answers || typeof draft.answers !== 'object' || Array.isArray(draft.answers)) return false;
  const current = activity.questions[draft.index];
  if (!validSelection(current, draft.selected, draft.checked)) return false;
  const expectedIds = activity.questions.slice(0, draft.index + (draft.checked ? 1 : 0)).map(question => question.id);
  if (Object.keys(draft.answers).length !== expectedIds.length) return false;
  for (const id of expectedIds) {
    const question = activity.questions.find(item => item.id === id)!;
    if (!validSelection(question, draft.answers[id], true)) return false;
  }
  return !draft.checked || JSON.stringify(draft.answers[current.id]) === JSON.stringify(draft.selected);
}
function draftKey(owner: string, activityId: string): string {
  return `draft:${encodeURIComponent(owner)}:${encodeURIComponent(activityId)}`;
}
export const saveGameDraft = (draft: GameDraft) =>
  transaction('cache', 'readwrite', store => store.put(draft, draftKey(draft.owner, draft.activityId)));
export const loadGameDraft = (owner: string, activityId: string) =>
  transaction<unknown>('cache', 'readonly', store => store.get(draftKey(owner, activityId)));
export const clearGameDraft = (owner: string, activityId: string) =>
  transaction('cache', 'readwrite', store => store.delete(draftKey(owner, activityId)));

const CONNECTION_MESSAGE = 'Não conseguimos falar com a plataforma. Confira a internet e tente novamente.';
export class ApiClientError extends Error {
  constructor(message: string, public readonly code?: string, public readonly status?: number) { super(message); this.name = 'ApiClientError'; }
}
/** The platform could not be reached, so trying again later may work; nothing was refused. */
export function isConnectionError(error: unknown): boolean {
  return error instanceof ApiClientError && (error.code === 'OFFLINE' || (error.status ?? 0) >= 500);
}
/** Answers already on this page, so each reply only needs to bring the new ones. */
let panelCopy: { version: string; submissions: Submission[] } | undefined;
export async function api(action?: PlatformAction, options?: { demo?: boolean; role?: Role; timeoutMs?: number }): Promise<ApiResult> {
  const demo = !action && options?.demo ? '?demo=1' + (options.role ? '&role=' + options.role : '') : '';
  const known = panelCopy, timeoutMs = options?.timeoutMs ?? 25_000;
  const controller = new AbortController();
  let timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response, result: ApiResult;
  try {
    response = await fetch('/api/platform' + demo, {
      method: action ? 'POST' : 'GET',
      headers: { ...(action ? { 'Content-Type': 'application/json' } : {}), ...(known ? { 'X-Letria-Submissions': known.version } : {}) },
      body: action ? JSON.stringify(action) : undefined,
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
    });
    // The server answered; a large school on a slow connection may take longer to arrive.
    clearTimeout(timer); timer = setTimeout(() => controller.abort(), timeoutMs * 3);
    // A proxy error or a Wi-Fi sign-in page is HTML, not a reply from the platform.
    if (!response.headers.get('content-type')?.includes('json')) throw new ApiClientError(CONNECTION_MESSAGE, 'OFFLINE', response.status);
    result = await response.json() as ApiResult;
  } catch (error) {
    throw error instanceof ApiClientError ? error : new ApiClientError(CONNECTION_MESSAGE, 'OFFLINE');
  } finally { clearTimeout(timer); }
  if (!response.ok || !result.ok) throw new ApiClientError(result.error || 'Não foi possível salvar. Tente novamente.', result.code, response.status);
  if (result.data) {
    const { submissionsSince, submissionsVersion, ...data } = result.data;
    // The same list is kept when nothing is new, so that panels have nothing to recalculate.
    if (submissionsSince && submissionsSince === known?.version) data.submissions = data.submissions.length ? [...data.submissions, ...known.submissions] : known.submissions;
    panelCopy = submissionsVersion ? { version: submissionsVersion, submissions: data.submissions } : undefined;
    result.data = data;
  }
  return result;
}
