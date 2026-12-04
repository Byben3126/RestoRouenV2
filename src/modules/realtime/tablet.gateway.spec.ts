import { Test, TestingModule } from '@nestjs/testing';

import { MikroORM } from '@mikro-orm/core';

import { TabletGateway } from './tablet.gateway';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeClient(auth: object = {}) {
  return {
    handshake: { auth },
    join: jest.fn(),
    emit: jest.fn(),
    disconnect: jest.fn(),
  };
}

// ─── Test suite ───────────────────────────────────────────────────────────────

describe('TabletGateway', () => {
  let gateway: TabletGateway;

  const findByTabletToken = jest.fn();

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TabletGateway,
        {
          provide: MikroORM,
          useValue: { em: { fork: () => ({ getRepository: () => ({ findByTabletToken }) }) } },
        },
      ],
    }).compile();

    gateway = module.get(TabletGateway);
  });

  // ── handleConnection ────────────────────────────────────────────────────────

  describe('handleConnection', () => {
    it('joins the outlet room and sends the names to display', async () => {
      findByTabletToken.mockResolvedValue({
        id: 'outlet-1',
        name: 'Rouen centre',
        restaurant: { name: 'Home Resto' },
      });
      const client = makeClient({ token: 'tablet-token' });

      await gateway.handleConnection(client as any);

      expect(findByTabletToken).toHaveBeenCalledWith('tablet-token');
      expect(client.join).toHaveBeenCalledWith('outlet:outlet-1');
      expect(client.emit).toHaveBeenCalledWith('outlet', {
        restaurantName: 'Home Resto',
        outletName: 'Rouen centre',
      });
      expect(client.disconnect).not.toHaveBeenCalled();
    });

    it('disconnects the client when the token matches no active outlet', async () => {
      findByTabletToken.mockResolvedValue(null);
      const client = makeClient({ token: 'revoked' });

      await gateway.handleConnection(client as any);

      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect(client.join).not.toHaveBeenCalled();
      expect(client.emit).not.toHaveBeenCalled();
    });

    it('disconnects the client when there is no token', async () => {
      const client = makeClient();

      await gateway.handleConnection(client as any);

      expect(findByTabletToken).not.toHaveBeenCalled();
      expect(client.disconnect).toHaveBeenCalledWith(true);
    });
  });
});
