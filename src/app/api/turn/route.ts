import { NextRequest } from 'next/server';
import { handleTurnPost } from '@/lib/turn-handler';

export async function POST(req: NextRequest) {
  return handleTurnPost(req);
}
