import { timingSafeEqual } from 'node:crypto';
import { sync } from '../../../lib/sync.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request) {
  const secret = process.env.DEALIX_SYNC_SECRET;
  const supplied = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + secret);
  if (!secret || expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const result = await sync();
    return Response.json(result, { status: result.busy ? 409 : 200 });
  } catch (error) {
    console.error('Dealix sync failed:', error.name, error.code);
    return Response.json({ error: 'Sync failed' }, { status: 503 });
  }
}
