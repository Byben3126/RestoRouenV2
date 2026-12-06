import { Logger } from '@nestjs/common';

import { MikroORM, RequestContext } from '@mikro-orm/core';
import { compare } from 'bcryptjs';
import { betterAuth } from 'better-auth';
import { mikroOrmAdapter } from 'better-auth-mikro-orm';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { verifyPassword } from 'better-auth/crypto';
import { admin, bearer, emailOTP, openAPI, twoFactor } from 'better-auth/plugins';

import type { EmailService } from '../../infrastructure/onesignal/email.service';
import {
  EMAIL_VERIFICATION_TEMPLATE,
  RESET_PASSWORD_TEMPLATE,
} from '../../infrastructure/onesignal/onesignal.constants';
import type { UserService } from '../user/user.service';
import { User } from './entities/user.entity';
import { twoFactorSession } from './two-factor-session.plugin';
import { v1Session } from './v1-session.plugin';

const logger = new Logger('Auth');

/** L'app envoie le prénom et le nom séparément à l'inscription par email */
type SignUpBody = { firstName?: string; lastName?: string };

/** Services Nest appelés par les hooks : création du compte, envoi des emails */
export interface AuthServices {
  userService: UserService;
  emailService: EmailService;
}

export const auth = (orm: MikroORM, services?: AuthServices) =>
  betterAuth({
    baseURL: process.env.API_URL,
    basePath: '/auth',
    database: mikroOrmAdapter(orm),

    // restorouen:// : l'app mobile envoie ses liens (ex. redirectTo du mot de passe oublié),
    // que Better Auth refuse s'ils ne sont pas dans cette liste
    trustedOrigins: [process.env.FRONTEND_URL || '', 'restorouen://'],
    account: {
      storeStateStrategy: 'database',
      skipStateCookieCheck: true,
    },
    advanced: {
      crossSubDomainCookies: {
        enabled: !!process.env.COOKIE_DOMAIN,
        domain: process.env.COOKIE_DOMAIN || 'localhost',
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      // Les comptes migrés de l'API V1 gardent leur hash bcrypt ($2b$…) ; les autres sont en scrypt.
      // Les nouveaux mots de passe sont toujours hachés en scrypt (hash par défaut de Better Auth).
      password: {
        verify: ({ hash, password }) =>
          hash.startsWith('$2') ? compare(password, hash) : verifyPassword({ hash, password }),
      },
      sendResetPassword: ({ user, url }) => {
        void services?.emailService.sendTemplate(user.email, RESET_PASSWORD_TEMPLATE, { url });
        return Promise.resolve();
      },
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        if (!user.emailVerified) {
          await orm.em.fork().nativeUpdate(User, { id: user.id }, { emailVerified: true });
        }
      },
    },
    emailVerification: {
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
    },
    socialProviders: {
      google: {
        clientId: [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_IOS_CLIENT_ID].filter(
          (id): id is string => !!id,
        ),
        clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
        redirectURI: `${process.env.API_URL}/auth/callback/google`,
      },
      apple: {
        clientId: 'com.restorouen.app',
      },
    },
    session: {
      additionalFields: {
        twoFactorVerifiedAt: { type: 'date', required: false, input: false },
      },
    },
    // bearer : l'app React Native s'authentifie par token (header Authorization) plutôt que par cookie
    plugins: [
      admin(),
      bearer(),
      twoFactor({ issuer: 'Resto Rouen' }),
      twoFactorSession(orm),
      v1Session(),
      emailOTP({
        otpLength: 5,
        expiresIn: 10 * 60,
        overrideDefaultEmailVerification: true,
        sendVerificationOTP: ({ email, otp, type }) => {
          if (type === 'email-verification') {
            void services?.emailService.sendTemplate(email, EMAIL_VERIFICATION_TEMPLATE, {
              code: otp,
            });
          }
          return Promise.resolve();
        },
      }),
      openAPI({ disableDefaultReference: true }),
    ],

    hooks: {
      // L'app envoie firstName et lastName ; Better Auth exige name : on le construit à partir d'eux.
      // async sans await : une erreur levée devient une promesse rejetée, comme Better Auth l'attend
      // eslint-disable-next-line @typescript-eslint/require-await
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/sign-up/email') {
          const body = (ctx.body ?? {}) as SignUpBody;

          if (!body.firstName || !body.lastName) {
            throw new APIError('BAD_REQUEST', { message: 'firstName and lastName are required' });
          }

          return { context: { body: { ...body, name: `${body.firstName} ${body.lastName}` } } };
        }
      }),

      // Toute réponse de Better Auth qui contient un user renvoie le même que GET /users/me
      after: createAuthMiddleware(async (ctx) => {
        const returned = ctx.context.returned as { user?: { id?: string } } | undefined;
        // Sans requête : appel interne (getSession des guards), rien n'est renvoyé à l'app
        if (!services || !ctx.request || returned instanceof APIError) return;

        const userId = returned?.user?.id;
        if (!userId) return;

        try {
          const user = await RequestContext.create(orm.em, () =>
            services.userService.getMe(userId),
          );
          return ctx.json({ ...returned, user });
        } catch (error) {
          // Le user de Better Auth reste dans la réponse plutôt que de la faire échouer
          logger.warn(`User ${userId} not mapped in the auth response: ${String(error)}`);
        }
      }),
    },

    ...(services && {
      databaseHooks: {
        user: {
          create: {
            after: async (user, ctx) => {
              const { firstName, lastName } = (ctx?.body ?? {}) as SignUpBody;
              try {
                // Attend l'AppUser et la Person : le compte est complet dès la réponse d'inscription.
                // Inscription Google : seul le nom complet est connu, il devient le prénom
                await RequestContext.create(orm.em, () =>
                  services.userService.createFromAuthUser({
                    userId: user.id,
                    email: user.email,
                    firstName: firstName ?? user.name,
                    lastName,
                  }),
                );
              } catch (error) {
                logger.error(`Sign-up failed for ${user.email}, user deleted`, error);
                await orm.em.fork().nativeDelete(User, { id: user.id });
                throw new APIError('INTERNAL_SERVER_ERROR', { message: 'Sign-up failed' });
              }
            },
          },
        },
      },
    }),
  });
