import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';

import { AdminController } from '../admin.controller';
import { AdminTwoFactorGuard } from './admin-two-factor.guard';

describe('AdminTwoFactorGuard', () => {
  const FRONTEND_URL = 'http://saas.test';
  const previousFrontendUrl = process.env.FRONTEND_URL;
  const guard = new AdminTwoFactorGuard();

  const run = (
    method: string,
    session: { twoFactorVerifiedAt?: Date | null },
    user: { twoFactorEnabled?: boolean },
  ) => {
    const res = { redirect: jest.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ method, session: { session, user } }),
        getResponse: () => res,
      }),
    } as unknown as ExecutionContext;
    return { res, allowed: () => guard.canActivate(context) };
  };

  beforeAll(() => {
    process.env.FRONTEND_URL = FRONTEND_URL;
  });
  afterAll(() => {
    process.env.FRONTEND_URL = previousFrontendUrl;
  });

  it('protects every route of the admin panel, impersonation included', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AdminController)).toEqual([AdminTwoFactorGuard]);
  });

  it('opens the panel to a session that passed a code', () => {
    const { res, allowed } = run(
      'GET',
      { twoFactorVerifiedAt: new Date() },
      { twoFactorEnabled: true },
    );

    expect(allowed()).toBe(true);
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it.each([
    ['has not enabled it', {}, { twoFactorEnabled: false }, 'setup'],
    [
      'enabled it but opened this session without a code (Google, email code)',
      { twoFactorVerifiedAt: null },
      { twoFactorEnabled: true },
      'verify',
    ],
  ])('sends an admin who %s to the Saas page', (_, session, user, step) => {
    const { res, allowed } = run('GET', session, user);

    expect(allowed()).toBe(false);
    expect(res.redirect).toHaveBeenCalledWith(`${FRONTEND_URL}/auth/admin-2fa?step=${step}`);
  });

  it('refuses the calls of the AdminJS interface (save, delete) without a verified session', () => {
    const { res, allowed } = run('POST', {}, { twoFactorEnabled: true });

    expect(allowed).toThrow(ForbiddenException);
    expect(res.redirect).not.toHaveBeenCalled();
  });
});
