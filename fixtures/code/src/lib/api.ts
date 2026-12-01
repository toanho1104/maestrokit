// API client used by every feature.
export type ApiResult<T> = { ok: boolean; data: T };

export const BASE_URL = 'https://example.invalid';

export async function get<T>(path: string): Promise<ApiResult<T>> {
  const res = await fetch(BASE_URL + path);
  return { ok: res.ok, data: (await res.json()) as T };
}

const client = { get };
export default client;
