import type { MikroORM } from '@mikro-orm/core';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';

import { Session } from './entities/session.entity';

const VERIFY_PATHS = ['/two-factor/verify-totp', '/two-factor/verify-backup-code'];

export const twoFactorSession = (orm: MikroORM) =>
  ({
    id: 'two-factor-session',
    hooks: {
      after: [
        {
          matcher: (ctx) => VERIFY_PATHS.includes(ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned as { token?: string } | APIError | undefined;
            if (returned instanceof APIError) return;

            const token = ctx.context.newSession?.session.token ?? returned?.token;
            if (token) {
              await orm.em
                .fork()
                .nativeUpdate(Session, { token }, { twoFactorVerifiedAt: new Date() });
            }
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
