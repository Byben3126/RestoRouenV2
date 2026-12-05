import {
  All,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  Inject,
  Next,
  Param,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

import { AuthService, Roles } from '@thallesp/nestjs-better-auth';
import { APIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import type { NextFunction, Request, Response, Router } from 'express';

import type { auth } from '../auth/auth';
import { ADMIN_ROUTER } from './admin.router';
import { AdminTwoFactorGuard } from './guards/admin-two-factor.guard';

/**
 * Requête venue d'une page de l'API elle-même (AdminJS). Sec-Fetch-Site quand le navigateur l'envoie ;
 * sinon (http hors localhost, où il n'est pas envoyé) le Referer, que les autres sites ne peuvent que
 * supprimer, pas imiter : absent, la requête est refusée.
 */
function isFromAdminPanel(req: Request): boolean {
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'same-origin';

  const referer = req.headers.referer;
  if (!referer) return false;
  try {
    return new URL(referer).host === req.headers.host;
  } catch {
    return false;
  }
}

/** AdminJS sur /admin : le guard global de nestjs-better-auth exige une session et le rôle admin */
@ApiExcludeController()
@Roles(['admin'])
@UseGuards(AdminTwoFactorGuard)
@Controller('admin')
export class AdminController {
  constructor(
    @Inject(ADMIN_ROUTER) private readonly adminRouter: Router,
    private readonly authService: AuthService<ReturnType<typeof auth>>,
  ) {}

  /**
   * Lien « Se connecter en tant que ce compte » de la fiche User d'AdminJS : ouvre une session à son
   * nom (1 h, marquée impersonatedBy) puis le dashboard du Saas. Better Auth refuse les comptes admin
   * et garde la session de l'admin dans le cookie admin_session (stopImpersonating la rétablit).
   * Déclarée avant le catch-all d'AdminJS, sinon elle ne serait jamais atteinte.
   */
  @Get('impersonate/:userId')
  async impersonate(@Param('userId') userId: string, @Req() req: Request, @Res() res: Response) {
    // Lien suivi depuis AdminJS uniquement : une autre page ne peut pas faire basculer la session (CSRF)
    if (!isFromAdminPanel(req)) throw new ForbiddenException('Open this link from the admin panel');

    try {
      const { headers } = await this.authService.api.impersonateUser({
        body: { userId },
        headers: fromNodeHeaders(req.headers),
        returnHeaders: true,
      });
      res.append('Set-Cookie', headers.getSetCookie());
    } catch (error) {
      if (error instanceof APIError)
        throw new HttpException(error.body ?? error.message, error.statusCode);
      throw error;
    }
    res.redirect(`${process.env.FRONTEND_URL}/dashboard`);
  }

  @All(['', '*path'])
  handle(@Req() req: Request, @Res() res: Response, @Next() next: NextFunction) {
    // Corps JSON ou formulaire déjà lu par les parsers du module d'auth : on le passe à AdminJS
    // comme l'aurait fait express-formidable, qui attendrait sinon sans fin un flux déjà consommé
    if (req.readableEnded) {
      Object.assign(req, {
        fields: (req.body as unknown) ?? {},
        files: {},
        express_formidable: { parsed: true },
      });
    }
    this.adminRouter(req, res, next);
  }
}
