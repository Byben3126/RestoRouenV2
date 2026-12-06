import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const V1_MIGRATION_NAMESPACE = Buffer.from('3c1f6b52a8e44d0e9b7a51c2f0d8e6a4', 'hex');

type V1RefreshTokenPayload = { user_id?: unknown; exp?: unknown };

export function v2UserId(v1UserId: number): string {
  const hash = createHash('sha1')
    .update(V1_MIGRATION_NAMESPACE)
    .update(`users:${v1UserId}`)
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function decodeHs256(token: string, secret: string): V1RefreshTokenPayload | null {
  const [header, payload, signature] = token.split('.');
  if (!header || !payload || !signature) return null;

  const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest();
  const received = Buffer.from(signature, 'base64url');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  try {
    const { alg } = JSON.parse(Buffer.from(header, 'base64url').toString()) as { alg?: string };
    if (alg !== 'HS256') return null;
    return JSON.parse(Buffer.from(payload, 'base64url').toString()) as V1RefreshTokenPayload;
  } catch {
    return null;
  }
}

export function readV1UserId(refreshToken: unknown): number | null {
  const secret = process.env.V1_TOKEN_SECRET;
  if (!secret || typeof refreshToken !== 'string') return null;

  const payload = decodeHs256(refreshToken, secret);
  if (typeof payload?.exp !== 'number' || payload.exp * 1000 <= Date.now()) return null;
  return typeof payload.user_id === 'number' ? payload.user_id : null;
}

export const v1Session = () =>
  ({
    id: 'v1-session',
    endpoints: {
      migrateV1Session: createAuthEndpoint('/migrate-v1', { method: 'POST' }, async (ctx) => {
        const v1UserId = readV1UserId((ctx.body as { refreshToken?: unknown })?.refreshToken);
        const user =
          v1UserId === null
            ? null
            : await ctx.context.internalAdapter.findUserById(v2UserId(v1UserId));
        if (!user) throw new APIError('UNAUTHORIZED', { message: 'Invalid V1 refresh token' });

        const session = await ctx.context.internalAdapter.createSession(user.id);
        return ctx.json({ token: session.token, user });
      }),
    },
  }) satisfies BetterAuthPlugin;
