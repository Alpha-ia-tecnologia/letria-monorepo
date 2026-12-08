import { database, withDatabase } from '@/lib/server/database';

export const dynamic = 'force-dynamic';

const answer = (ok: boolean) => Response.json({ ok }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
const checkDatabase = withDatabase(async () => {
  try { await database().prepare('SELECT 1 AS ok').first(); return answer(true); }
  catch { return answer(false); }
});
/**
 * Liveness only, so that a database outage does not restart the container. A monitor that must know
 * whether the school can use the platform asks for /api/health?banco=1.
 */
export function GET(request: Request) {
  return new URL(request.url).searchParams.get('banco') === '1' ? checkDatabase(request) : answer(true);
}
