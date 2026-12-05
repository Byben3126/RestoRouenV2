import type { MikroORM } from '@mikro-orm/core';
import { APIError } from 'better-auth/api';

import { Session } from './entities/session.entity';
import { twoFactorSession } from './two-factor-session.plugin';

type Hook = {
  matcher: (ctx: { path?: string }) => boolean;
  handler: (ctx: {
    context: { returned: unknown; newSession?: { session: { token: string } } | null };
  }) => Promise<void>;
};

describe('twoFactorSession', () => {
  const nativeUpdate = jest.fn();
  const orm = { em: { fork: () => ({ nativeUpdate }) } } as unknown as MikroORM;
  const [hook] = twoFactorSession(orm).hooks.after as unknown as Hook[];
  const marked = (token: string) =>
    expect(nativeUpdate).toHaveBeenCalledWith(
      Session,
      { token },
      { twoFactorVerifiedAt: expect.any(Date) as Date },
    );

  beforeEach(() => jest.clearAllMocks());

  it('runs after the routes that check a code only', () => {
    expect(hook.matcher({ path: '/two-factor/verify-totp' })).toBe(true);
    expect(hook.matcher({ path: '/two-factor/verify-backup-code' })).toBe(true);
    expect(hook.matcher({ path: '/two-factor/enable' })).toBe(false);
    expect(hook.matcher({ path: '/sign-in/email' })).toBe(false);
    expect(hook.matcher({})).toBe(false);
  });

  it('marks the session opened by the code (sign-in, or when enabling 2FA)', async () => {
    await hook.handler({
      context: { returned: { token: 'old' }, newSession: { session: { token: 'new' } } },
    });

    marked('new');
  });

  it('marks the session already opened (Google sign-in) that the code was checked for', async () => {
    await hook.handler({ context: { returned: { token: 'current' }, newSession: null } });

    marked('current');
  });

  it('marks nothing for a wrong code', async () => {
    await hook.handler({
      context: { returned: new APIError('UNAUTHORIZED', { message: 'Invalid code' }) },
    });

    expect(nativeUpdate).not.toHaveBeenCalled();
  });
});
