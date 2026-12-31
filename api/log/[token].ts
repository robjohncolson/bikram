import { handleLiveLogRequest } from '../logHandler.js';
import { resolveLiveLogStore } from '../liveLogStore.js';

async function handle(request: Request): Promise<Response> {
  return handleLiveLogRequest(request, resolveLiveLogStore());
}

export const GET = handle;
export const HEAD = handle;
export const PUT = handle;
export const DELETE = handle;
export const OPTIONS = handle;
