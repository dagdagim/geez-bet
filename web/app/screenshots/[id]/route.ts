import { getDb } from '@/lib/db';
import { imageType, readScreenshot } from '@/lib/deposits';
import { currentUser } from '@/lib/session';

/** The screenshot of a payment, for admins and the player who sent it. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const id = Number((await params).id);
  const picture = user && Number.isSafeInteger(id) ? await readScreenshot(await getDb(), id, user) : null;
  if (!picture) return new Response('Not found', { status: 404 });
  return new Response(picture, {
    headers: {
      'Content-Type': imageType(picture) ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
