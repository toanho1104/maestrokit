import client, { get } from '@/lib/api';

export function useAuth() {
  return { client, me: () => get<{ id: string }>('/me') };
}
