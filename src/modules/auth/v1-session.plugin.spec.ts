import { APIError } from 'better-auth/api';
import { createHmac } from 'node:crypto';

import { readV1UserId, v1Session, v2UserId } from './v1-session.plugin';

type Endpoint = (ctx: {
  body: unknown;
  context: { internalAdapter: { findUserById: jest.Mock; createSession: jest.Mock } };
  json: (data: unknown) => unknown;
}) => Promise<unknown>;

const SECRET = 'v1-secret';
const inOneDay = () => Math.floor(Date.now() / 1000) + 24 * 60 * 60;

function sign(payload: object, { secret = SECRET, alg = 'HS256' } = {}) {
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
  const unsigned = `${encode({ alg, typ: 'JWT' })}.${encode(payload)}`;
  const signature = createHmac('sha256', secret).update(unsigned).digest('base64url');
  return `${unsigned}.${signature}`;
}

describe('v1Session', () => {
  const previousSecret = process.env.V1_TOKEN_SECRET;

  beforeEach(() => {
    process.env.V1_TOKEN_SECRET = SECRET;
  });
  afterAll(() => {
    process.env.V1_TOKEN_SECRET = previousSecret;
  });

  describe('readV1UserId', () => {
    it('reads the user id of a valid V1 refresh token', () => {
      expect(readV1UserId(sign({ user_id: 42, exp: inOneDay() }))).toBe(42);
    });

    it.each([
      ['expired', sign({ user_id: 42, exp: Math.floor(Date.now() / 1000) - 1 })],
      ['without expiration', sign({ user_id: 42 })],
      ['signed with another secret', sign({ user_id: 42, exp: inOneDay() }, { secret: 'other' })],
      ['with another algorithm', sign({ user_id: 42, exp: inOneDay() }, { alg: 'none' })],
      ['without user id', sign({ exp: inOneDay() })],
      ['malformed', 'not-a-jwt'],
      ['not a string', 42],
    ])('refuses a token %s', (_, token) => {
      expect(readV1UserId(token)).toBeNull();
    });

    it('refuses every token when V1_TOKEN_SECRET is not set', () => {
      delete process.env.V1_TOKEN_SECRET;

      expect(readV1UserId(sign({ user_id: 42, exp: inOneDay() }))).toBeNull();
    });
  });

  describe('POST /migrate-v1', () => {
    const endpoint = v1Session().endpoints.migrateV1Session as unknown as Endpoint;
    const findUserById = jest.fn();
    const createSession = jest.fn();
    const call = (body: unknown) =>
      endpoint({
        body,
        context: { internalAdapter: { findUserById, createSession } },
        json: (data) => data,
      });

    beforeEach(() => jest.clearAllMocks());

    it('opens a session for the migrated user and returns its token', async () => {
      const user = { id: v2UserId(42) };
      findUserById.mockResolvedValue(user);
      createSession.mockResolvedValue({ token: 'v2-token' });

      const response = await call({ refreshToken: sign({ user_id: 42, exp: inOneDay() }) });

      expect(findUserById).toHaveBeenCalledWith(v2UserId(42));
      expect(createSession).toHaveBeenCalledWith(user.id);
      expect(response).toEqual({ token: 'v2-token', user });
    });

    it('refuses a user missing from the V2', async () => {
      findUserById.mockResolvedValue(null);

      await expect(
        call({ refreshToken: sign({ user_id: 42, exp: inOneDay() }) }),
      ).rejects.toBeInstanceOf(APIError);
      expect(createSession).not.toHaveBeenCalled();
    });

    it('refuses an invalid token without looking up a user', async () => {
      await expect(call({ refreshToken: 'not-a-jwt' })).rejects.toBeInstanceOf(APIError);
      expect(findUserById).not.toHaveBeenCalled();
    });
  });
});
