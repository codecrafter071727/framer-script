const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export type Fetched = {
  url: string;
  status: number;
  headers: Headers;
  body: Buffer;
  text: string;
};

export async function fetchUrl(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Fetched> {
  const timeoutMs = init.timeoutMs ?? 45000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      redirect: init.redirect ?? "follow",
      signal: controller.signal,
      headers: {
        "user-agent": UA,
        accept: "*/*",
        ...(init.headers ?? {}),
      },
    });
    const body = Buffer.from(await response.arrayBuffer());
    return {
      url: response.url || url,
      status: response.status,
      headers: response.headers,
      body,
      text: body.toString("utf8"),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function mapPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  }
  const runners = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(runners);
  return results;
}

export function log(message: string) {
  console.log(message);
}
