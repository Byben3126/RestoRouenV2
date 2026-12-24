import { INestApplication } from '@nestjs/common';

import { RequestContext } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/postgresql';
import { AuthService as BetterAuthService } from '@thallesp/nestjs-better-auth';
import { createHmac } from 'crypto';
import nock from 'nock';
import request from 'supertest';

import { Order } from '../src/modules/hubrise/entities';
import { HubriseService } from '../src/modules/hubrise/hubrise.service';
import { Outlet } from '../src/modules/restaurant/entities/outlet.entity';
import { Restaurant } from '../src/modules/restaurant/entities/restaurant.entity';
import { cleanBaseFixtures, createTestApp, seedBaseFixtures } from './helpers/app.helper';

describe('HubriseController (integration)', () => {
  let app: INestApplication;
  let em: EntityManager;
  let restaurantId: string;
  let outletId: string;
  const previousEnv = { ...process.env };

  beforeAll(async () => {
    Object.assign(process.env, {
      HUBRISE_CLIENT_ID: 'client-id',
      HUBRISE_CLIENT_SECRET: 'client-secret',
      PUBLIC_API_URL: 'https://api.example.com',
      ORDER_TOKEN_SECRET: 'order-token-secret',
    });
    nock.disableNetConnect();
    nock.enableNetConnect('127.0.0.1');
    const ctx = await createTestApp();
    app = ctx.app;
    em = ctx.em;
    ({ restaurantId } = await seedBaseFixtures(em));
    const fork = em.fork();
    const outlet = fork.create(Outlet, {
      restaurant: fork.getReference(Restaurant, restaurantId),
      name: 'Test Outlet',
    } as any);
    await fork.flush();
    outletId = outlet.id;
    // HubRise renvoie le navigateur de l'admin, sans garantie de session sur ce domaine
    app
      .get<BetterAuthService, { api: { getSession: jest.Mock } }>(BetterAuthService)
      .api.getSession.mockResolvedValue(null);
  });

  afterAll(async () => {
    await em.fork().nativeDelete(Order, { restaurant: restaurantId });
    await em.fork().nativeDelete(Outlet, { restaurant: restaurantId });
    await cleanBaseFixtures(em, restaurantId);
    await app.close();
    nock.enableNetConnect();
    process.env = previousEnv;
  });

  afterEach(() => {
    expect(nock.isDone()).toBe(true);
    nock.cleanAll();
  });

  it('connects the outlet to its HubRise location without a session', async () => {
    nock('https://manager.hubrise.com')
      .post('/oauth2/v1/token', 'code=the-code&client_id=client-id&client_secret=client-secret')
      .reply(200, { access_token: 'the-token', location_id: 'loc-1' });
    nock('https://api.hubrise.com/v1', { reqheaders: { 'X-Access-Token': 'the-token' } })
      .post('/callback', {
        url: `https://api.example.com/hubrize/order/${outletId}`,
        events: { order: ['create', 'update'] },
      })
      .reply(200, {});

    await request(app.getHttpServer())
      .get(`/hubrize/oauth/callback/${outletId}`)
      .query({ code: 'the-code' })
      .expect(200, { connected: true });

    const outlet = await em.fork().findOneOrFail(Outlet, outletId);
    expect(outlet).toMatchObject({
      hubriseAccessToken: 'the-token',
      hubriseLocationId: 'loc-1',
    });
  });

  it('answers 400 without a code', async () => {
    await request(app.getHttpServer()).get(`/hubrize/oauth/callback/${outletId}`).expect(400);
  });

  it('answers 404 for an unknown outlet', async () => {
    await request(app.getHttpServer())
      .get('/hubrize/oauth/callback/00000000-0000-4000-8000-000000000000')
      .query({ code: 'the-code' })
      .expect(404);
  });

  describe('disconnect', () => {
    const connect = () =>
      em
        .fork()
        .nativeUpdate(
          Outlet,
          { id: outletId },
          { hubriseAccessToken: 'the-token', hubriseLocationId: 'loc-1' },
        );
    const disconnect = () =>
      RequestContext.create(em, () => app.get(HubriseService).disconnect(outletId));
    const expectDisconnected = async () => {
      const outlet = await em.fork().findOneOrFail(Outlet, outletId);
      expect(outlet.hubriseAccessToken).toBeNull();
      expect(outlet.hubriseLocationId).toBeNull();
    };

    it('deletes the callback, revokes the token and forgets the location', async () => {
      await connect();
      nock('https://api.hubrise.com/v1', { reqheaders: { 'X-Access-Token': 'the-token' } })
        .delete('/callback')
        .reply(200, {});
      nock('https://manager.hubrise.com')
        .post('/oauth2/v1/revoke', 'token=the-token')
        .basicAuth({ user: 'client-id', pass: 'client-secret' })
        .reply(200, {});

      await disconnect();

      await expectDisconnected();
    });

    it('forgets the location when HubRise already revoked the token', async () => {
      await connect();
      nock('https://api.hubrise.com/v1').delete('/callback').reply(401, {});
      nock('https://manager.hubrise.com').post('/oauth2/v1/revoke').reply(401, {});

      await disconnect();

      await expectDisconnected();
    });
  });

  describe('POST /hubrize/order/:outletId', () => {
    const event = { resource_type: 'order', event_type: 'create', order_id: 'o-1' };
    const body = JSON.stringify(event);
    const sign = (payload: string, secret = 'client-secret') =>
      createHmac('sha256', secret).update(payload).digest('hex');
    const sendEvent = (payload: string, signature?: string) => {
      const req = request(app.getHttpServer())
        .post(`/hubrize/order/${outletId}`)
        .set('Content-Type', 'application/json');
      if (signature) req.set('X-HubRise-Hmac-SHA256', signature);
      return req.send(payload);
    };

    it('accepts an event signed by HubRise', async () => {
      await sendEvent(body, sign(body)).expect(200, { received: true });
    });

    it('answers 401 without the HubRise signature', async () => {
      await sendEvent(body).expect(401);
    });

    it('answers 401 when the body was not signed with the client secret', async () => {
      await sendEvent(body, sign(body, 'other-secret')).expect(401);
      await sendEvent(JSON.stringify({ ...event, event_type: 'update' }), sign(body)).expect(401);
    });

    it('refuses everything while the client secret is empty', async () => {
      process.env.HUBRISE_CLIENT_SECRET = '';
      try {
        await sendEvent(body, sign(body, '')).expect(500);
      } finally {
        process.env.HUBRISE_CLIENT_SECRET = 'client-secret';
      }
    });

    describe('with the order', () => {
      const HUBRISE_ORDER_ID = 'it-hubrise-order';
      const sendOrder = (state: Record<string, unknown> = {}, eventType = 'create') => {
        const payload = JSON.stringify({
          resource_type: 'order',
          event_type: eventType,
          order_id: HUBRISE_ORDER_ID,
          new_state: {
            id: HUBRISE_ORDER_ID,
            location_id: 'loc-1',
            status: 'new',
            total: '50.60 EUR',
            ref: '42',
            created_at: '2026-11-12T12:30:00+01:00',
            ...state,
          },
        });
        return sendEvent(payload, sign(payload));
      };
      const findOrders = () => em.fork().find(Order, { hubriseOrderId: HUBRISE_ORDER_ID });

      beforeAll(async () => {
        await em.fork().nativeUpdate(Outlet, { id: outletId }, { hubriseLocationId: 'loc-1' });
      });

      afterEach(async () => {
        await em.fork().nativeDelete(Order, { restaurant: restaurantId });
      });

      it('saves the order on the restaurant and the outlet, in cents', async () => {
        await sendOrder().expect(200, { received: true });

        const [order] = await findOrders();
        expect(order).toMatchObject({
          status: 'new',
          ref: '42',
          total: 5060,
          currency: 'EUR',
          points: 50,
          orderedAt: new Date('2026-11-12T11:30:00Z'),
        });
        expect(order.restaurant.id).toBe(restaurantId);
        expect(order.outlet?.id).toBe(outletId);
        expect(order.claimedAt).toBeNull();
      });

      it('updates the same order on the next events', async () => {
        await sendOrder().expect(200);
        await sendOrder({ status: 'completed', total: '52.00 EUR' }, 'update').expect(200);

        const orders = await findOrders();
        expect(orders).toHaveLength(1);
        expect(orders[0]).toMatchObject({ status: 'completed', total: 5200, points: 52 });
      });

      it('ignores an order of another location', async () => {
        await sendOrder({ location_id: 'loc-2' }).expect(200);

        expect(await findOrders()).toHaveLength(0);
      });
    });
  });
});
