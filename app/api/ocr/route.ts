import { getUser, errJson, sarvamConfigured } from '@/lib/server/auth';
import { ocrSubmit, ocrStatus } from '@/lib/server/sarvam';

export const runtime = 'nodejs';

// POST /api/ocr {imageBase64, mime} → {jobId}   (one compressed page at a time, plan.md 8.4)
// GET  /api/ocr?jobId=… → {status, text?}
// B-06: cap is per-user (20/day) and only counts pages whose submit succeeded;
// jobs are owned by the submitting user.
let ocrByUser = new Map<string, number>();
const ocrJobs = new Map<string, string>();
const OCR_DAILY_CAP = 20;

export async function POST(req: Request) {
  try {
    const user = await getUser(req);
    if (!sarvamConfigured()) return Response.json({ code: 'UPSTREAM_FAILED', message: 'OCR needs a Sarvam key (see README)' }, { status: 503 });
    const { imageBase64, mime = 'image/jpeg', language = 'en-IN' } = await req.json().catch(() => ({}));
    if (!imageBase64 || imageBase64.length > 6 * 1024 * 1024) return Response.json({ code: 'TOO_LONG', message: 'Page image too large.' }, { status: 400 });
    const day = new Date().toISOString().slice(0, 10);
    const key = `${user.id}:${day}`;
    if ((ocrByUser.get(key) || 0) >= OCR_DAILY_CAP) return Response.json({ code: 'DAILY_CAP', message: "Today's scan allowance (20 pages) is used up." }, { status: 429 });
    const jobId = await ocrSubmit(imageBase64, mime, language === 'hi-IN' ? 'hi-IN' : 'en-IN');
    ocrByUser.set(key, (ocrByUser.get(key) || 0) + 1);
    ocrJobs.set(jobId, user.id);
    return Response.json({ jobId });
  } catch (e) { return errJson(e); }
}

export async function GET(req: Request) {
  try {
    const user = await getUser(req);
    if (!sarvamConfigured()) return Response.json({ code: 'UPSTREAM_FAILED', message: 'OCR needs a Sarvam key (see README)' }, { status: 503 });
    const jobId = new URL(req.url).searchParams.get('jobId') || '';
    // SRV-006: UUID-shaped IDs only; never insert untrusted strings into upstream URLs.
    if (!jobId) return Response.json({ code: 'UPSTREAM_FAILED', message: 'Missing jobId' }, { status: 400 });
    if (!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|[A-Za-z0-9_-]{8,80})$/i.test(jobId)) return Response.json({ code: 'UPSTREAM_FAILED', message: 'Invalid jobId' }, { status: 400 });
    const owner = ocrJobs.get(jobId);
    if (owner && owner !== user.id) return Response.json({ code: 'UPSTREAM_FAILED', message: 'Job not found.' }, { status: 404 });
    const r = await ocrStatus(jobId);
    return Response.json(r);
  } catch (e) { return errJson(e); }
}
