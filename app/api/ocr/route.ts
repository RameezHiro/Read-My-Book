import { getUser, errJson, sarvamConfigured } from '@/lib/server/auth';
import { ocrSubmit, ocrStatus } from '@/lib/server/sarvam';

export const runtime = 'nodejs';

// POST /api/ocr {imageBase64, mime} → {jobId}   (one compressed page at a time, plan.md 8.4)
// GET  /api/ocr?jobId=… → {status, text?}
let ocrToday = { day: '', pages: 0 };
const OCR_DAILY_CAP = 20;

export async function POST(req: Request) {
  try {
    await getUser(req);
    if (!sarvamConfigured()) return Response.json({ code: 'UPSTREAM_FAILED', message: 'OCR needs a Sarvam key (see README)' }, { status: 503 });
    const { imageBase64, mime = 'image/jpeg' } = await req.json().catch(() => ({}));
    if (!imageBase64 || imageBase64.length > 6 * 1024 * 1024) return Response.json({ code: 'TOO_LONG', message: 'Page image too large.' }, { status: 400 });
    const day = new Date().toISOString().slice(0, 10);
    if (ocrToday.day !== day) ocrToday = { day, pages: 0 };
    if (ocrToday.pages >= OCR_DAILY_CAP) return Response.json({ code: 'DAILY_CAP', message: "Today's scan allowance (20 pages) is used up." }, { status: 429 });
    ocrToday.pages++;
    const jobId = await ocrSubmit(imageBase64, mime);
    return Response.json({ jobId });
  } catch (e) { return errJson(e); }
}

export async function GET(req: Request) {
  try {
    await getUser(req);
    const jobId = new URL(req.url).searchParams.get('jobId') || '';
    if (!jobId) return Response.json({ code: 'UPSTREAM_FAILED', message: 'Missing jobId' }, { status: 400 });
    const r = await ocrStatus(jobId);
    return Response.json(r);
  } catch (e) { return errJson(e); }
}
