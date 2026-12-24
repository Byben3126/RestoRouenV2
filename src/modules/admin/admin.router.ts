import type { MikroORM } from '@mikro-orm/core';
import type { RecordActionResponse } from 'adminjs';
import { Router } from 'express';

import { User } from '../auth/entities/user.entity';
import { Outlet } from '../restaurant/entities/outlet.entity';

/** Router Express d'AdminJS, injecté dans AdminController */
export const ADMIN_ROUTER = Symbol('ADMIN_ROUTER');

/**
 * Construit AdminJS, monté sous /admin. Imports dynamiques : AdminJS (publié en ESM, qui génère son
 * bundle front au démarrage) n'est chargé que si ce provider est utilisé ; les tests le remplacent.
 */
export async function createAdminRouter(orm: MikroORM): Promise<Router> {
  const [{ default: AdminJS }, { default: AdminJSExpress }, { Database, Resource }] =
    await Promise.all([import('adminjs'), import('@adminjs/express'), import('@adminjs/mikroorm')]);

  AdminJS.registerAdapter({ Database, Resource });
  const admin = new AdminJS({
    rootPath: '/admin',
    databases: [orm],
    // Ressources personnalisées : elles remplacent celles que databases crée par défaut
    resources: [
      {
        resource: { model: Outlet, orm },
        options: {
          properties: {
            // Champ calculé par show.after ; en richtext pour qu'AdminJS affiche le lien en HTML
            hubrise: {
              type: 'richtext',
              isVisible: { show: true, list: false, edit: false, filter: false },
            },
          },
          actions: {
            show: {
              after: (response: RecordActionResponse) => {
                response.record.params.hubrise = response.record.params.hubriseLocationId
                  ? hubriseDisconnectLink(response.record.id)
                  : hubriseConnectLink(response.record.id);
                return response;
              },
            },
          },
        },
      },
      {
        resource: { model: User, orm },
        options: {
          properties: {
            // Lien vers AdminController.impersonate, calculé par show.after comme celui de HubRise
            impersonate: {
              type: 'richtext',
              isVisible: { show: true, list: false, edit: false, filter: false },
            },
          },
          actions: {
            show: {
              after: (response: RecordActionResponse) => {
                response.record.params.impersonate = impersonateLink(response.record.id);
                return response;
              },
            },
          },
        },
      },
    ],
  });
  return Router().use('/admin', AdminJSExpress.buildRouter(admin));
}

/** Connexion au Saas en tant que ce compte, par AdminController.impersonate */
function impersonateLink(userId: string): string {
  const id = encodeURIComponent(userId);
  return `<a href="/admin/impersonate/${id}">Se connecter au Saas en tant que ce compte</a><br><a href="/admin/impersonate-mobile/${id}">Se connecter sur l'app mobile en tant que ce compte</a>`;
}

/** Lien vers l'autorisation HubRise de l'établissement ; HubRise revient ensuite sur le callback de l'API */
function hubriseConnectLink(outletId: string): string {
  const clientId = process.env.HUBRISE_CLIENT_ID;
  if (!clientId) return 'HUBRISE_CLIENT_ID non configuré';

  const params = new URLSearchParams({
    redirect_uri: `${process.env.API_URL}/hubrize/oauth/callback/${outletId}`,
    client_id: clientId,
    scope: 'location[orders.read]',
  });
  return `<a href="https://manager.hubrise.com/oauth2/v1/authorize?${params.toString()}" target="_blank">Connecter HubRise</a>`;
}

function hubriseDisconnectLink(outletId: string): string {
  return `<a href="/admin/hubrise-disconnect/${encodeURIComponent(outletId)}">Déconnecter HubRise</a>`;
}
