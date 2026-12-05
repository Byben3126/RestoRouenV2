import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

import type { Request, Response } from 'express';

type AdminSession = {
  session?: { twoFactorVerifiedAt?: Date | null };
  user?: { twoFactorEnabled?: boolean | null };
};

@Injectable()
export class AdminTwoFactorGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { session?: AdminSession }>();
    const { session, user } = req.session ?? {};

    if (user?.twoFactorEnabled && session?.twoFactorVerifiedAt) return true;

    if (req.method !== 'GET') throw new ForbiddenException('Two-factor authentication required');

    const step = user?.twoFactorEnabled ? 'verify' : 'setup';
    http
      .getResponse<Response>()
      .redirect(`${process.env.FRONTEND_URL}/auth/admin-2fa?step=${step}`);
    return false;
  }
}
