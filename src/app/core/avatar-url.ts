const noisyAvatarHosts = new Set([
  'lh3.googleusercontent.com',
]);

export function cleanAvatarUrl(value?: string | null): string | undefined {
  const trimmed = String(value || '').trim();
  if (!trimmed) return undefined;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (noisyAvatarHosts.has(url.hostname.toLowerCase())) return undefined;
    } catch {
      return undefined;
    }
  }

  return trimmed;
}
