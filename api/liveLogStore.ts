export interface LiveLogRecord {
  writeKeyHash: string;
  markdown: string;
  updatedAt: string;
  sessionCount: number;
}

export interface LiveLogStore {
  get(token: string): Promise<LiveLogRecord | null>;
  put(token: string, record: LiveLogRecord): Promise<void>;
  delete(token: string): Promise<void>;
}

const memory = new Map<string, LiveLogRecord>();

export function createMemoryLiveLogStore(
  backing: Map<string, LiveLogRecord> = memory,
): LiveLogStore {
  return {
    async get(token) {
      return backing.get(token) ?? null;
    },
    async put(token, record) {
      backing.set(token, record);
    },
    async delete(token) {
      backing.delete(token);
    },
  };
}

function blobPath(token: string): string {
  return `llm-log/${token}.json`;
}

function blobConfigured(): boolean {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN ||
      process.env.BLOB_STORE_ID ||
      process.env.VERCEL_OIDC_TOKEN,
  );
}

export function createBlobLiveLogStore(): LiveLogStore {
  return {
    async get(token) {
      const { get } = await import('@vercel/blob');
      const result = await get(blobPath(token), { access: 'private', useCache: false });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      const text = await new Response(result.stream).text();
      try {
        const parsed = JSON.parse(text) as Partial<LiveLogRecord>;
        if (
          typeof parsed.writeKeyHash !== 'string' ||
          typeof parsed.markdown !== 'string' ||
          typeof parsed.updatedAt !== 'string'
        ) {
          return null;
        }
        return {
          writeKeyHash: parsed.writeKeyHash,
          markdown: parsed.markdown,
          updatedAt: parsed.updatedAt,
          sessionCount: typeof parsed.sessionCount === 'number' ? parsed.sessionCount : 0,
        };
      } catch {
        return null;
      }
    },
    async put(token, record) {
      const { put } = await import('@vercel/blob');
      await put(blobPath(token), JSON.stringify(record), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json',
        cacheControlMaxAge: 0,
      });
    },
    async delete(token) {
      const { del } = await import('@vercel/blob');
      await del(blobPath(token));
    },
  };
}

export function resolveLiveLogStore(): LiveLogStore {
  if (process.env.LIVE_LOG_STORE === 'memory') {
    return createMemoryLiveLogStore();
  }
  if (blobConfigured() || process.env.VERCEL) {
    return createBlobLiveLogStore();
  }
  return createMemoryLiveLogStore();
}
