import { ForbiddenException, HttpException } from '@nestjs/common';

import { APIError } from 'better-auth/api';
import type { NextFunction, Request, Response, Router } from 'express';

import { AdminController } from './admin.controller';

describe('AdminController', () => {
  let controller: AdminController;
  let adminRouter: jest.Mock;
  const res = {} as Response;
  const next = jest.fn() as NextFunction;
  const impersonateUser = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    adminRouter = jest.fn();
    controller = new AdminController(
      adminRouter as unknown as Router,
      {
        api: { impersonateUser },
      } as unknown as ConstructorParameters<typeof AdminController>[1],
      {} as ConstructorParameters<typeof AdminController>[2],
    );
  });

  describe('impersonate', () => {
    const FRONTEND_URL = 'http://saas.test';
    const previousFrontendUrl = process.env.FRONTEND_URL;
    const cookies = [
      'better-auth.session_token=target; Path=/',
      'better-auth.admin_session=admin; Path=/',
    ];
    const fromAdmin = {
      headers: { cookie: 'better-auth.session_token=admin', 'sec-fetch-site': 'same-origin' },
    } as unknown as Request;
    const makeRes = () => ({ append: jest.fn(), redirect: jest.fn() });

    beforeAll(() => {
      process.env.FRONTEND_URL = FRONTEND_URL;
    });
    afterAll(() => {
      process.env.FRONTEND_URL = previousFrontendUrl;
    });

    it('opens a session as the user with the admin session, then the Saas dashboard', async () => {
      const headers = new Headers();
      cookies.forEach((cookie) => headers.append('set-cookie', cookie));
      impersonateUser.mockResolvedValue({ headers });
      const response = makeRes();

      await controller.impersonate('user-1', fromAdmin, response as unknown as Response);

      // Better Auth reconnaît l'admin à son cookie de session
      const [[sent]] = impersonateUser.mock.calls as [[{ body: object; headers: Headers }]];
      expect(sent.body).toEqual({ userId: 'user-1' });
      expect(sent).toMatchObject({ returnHeaders: true });
      expect(sent.headers.get('cookie')).toBe('better-auth.session_token=admin');
      expect(response.append).toHaveBeenCalledWith('Set-Cookie', cookies);
      expect(response.redirect).toHaveBeenCalledWith(`${FRONTEND_URL}/dashboard`);
    });

    it('accepts the link of the admin panel without Sec-Fetch-Site (http outside localhost), by its Referer', async () => {
      impersonateUser.mockResolvedValue({ headers: new Headers() });
      const req = {
        headers: { host: 'api.local:3080', referer: 'http://api.local:3080/admin/resources/User' },
      } as unknown as Request;
      const response = makeRes();

      await controller.impersonate('user-1', req, response as unknown as Response);

      expect(impersonateUser).toHaveBeenCalled();
      expect(response.redirect).toHaveBeenCalledWith(`${FRONTEND_URL}/dashboard`);
    });

    it.each([
      ['another site', { 'sec-fetch-site': 'cross-site' }],
      ['the address bar', { 'sec-fetch-site': 'none' }],
      [
        'another site, even with a Referer of the API',
        { 'sec-fetch-site': 'cross-site', referer: 'http://api.local:3080/admin' },
      ],
      ['another site, without Sec-Fetch-Site', { referer: 'http://evil.test/page' }],
      ['a page hiding its Referer, without Sec-Fetch-Site', {}],
      ['a malformed Referer', { referer: 'not a url' }],
    ])('refuses a link followed from %s', async (_, headers) => {
      const req = { headers: { host: 'api.local:3080', ...headers } } as unknown as Request;

      await expect(
        controller.impersonate('user-1', req, makeRes() as unknown as Response),
      ).rejects.toThrow(ForbiddenException);
      expect(impersonateUser).not.toHaveBeenCalled();
    });

    it('answers with the status of Better Auth when it refuses (admin account, unknown user)', async () => {
      const refusal = Object.assign(
        new APIError('FORBIDDEN', { message: 'You cannot impersonate admins' }),
        { statusCode: 403 },
      );
      impersonateUser.mockRejectedValue(refusal);
      const response = makeRes();

      const error = await controller
        .impersonate('admin-1', fromAdmin, response as unknown as Response)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(403);
      expect(response.append).not.toHaveBeenCalled();
      expect(response.redirect).not.toHaveBeenCalled();
    });
  });

  describe('impersonateMobile', () => {
    const fromAdmin = {
      headers: { cookie: 'better-auth.session_token=admin', 'sec-fetch-site': 'same-origin' },
    } as unknown as Request;
    const makeRes = () => {
      const response = { append: jest.fn(), send: jest.fn(), type: jest.fn() };
      response.type.mockReturnValue(response);
      return response;
    };

    it('shows a QR code of the app link with the session token, without touching the admin session', async () => {
      impersonateUser.mockResolvedValue({ session: { token: 'target-token' }, user: {} });
      const response = makeRes();

      await controller.impersonateMobile('user-1', fromAdmin, response as unknown as Response);

      const [[sent]] = impersonateUser.mock.calls as [[{ body: object; returnHeaders?: boolean }]];
      expect(sent.body).toEqual({ userId: 'user-1' });
      expect(sent.returnHeaders).toBeUndefined();
      expect(response.append).not.toHaveBeenCalled();
      expect(response.type).toHaveBeenCalledWith('html');
      const [[html]] = response.send.mock.calls as [[string]];
      expect(html).toContain('href="restorouen://impersonate?token=target-token"');
      expect(html).toContain('<svg');
    });

    it('refuses a link followed from another site', async () => {
      const req = {
        headers: { host: 'api.local:3080', 'sec-fetch-site': 'cross-site' },
      } as unknown as Request;

      await expect(
        controller.impersonateMobile('user-1', req, makeRes() as unknown as Response),
      ).rejects.toThrow(ForbiddenException);
      expect(impersonateUser).not.toHaveBeenCalled();
    });
  });

  it('hands the request to the AdminJS router', () => {
    const req = { url: '/admin/resources/User', readableEnded: false } as Request;

    controller.handle(req, res, next);

    expect(adminRouter).toHaveBeenCalledWith(req, res, next);
  });

  it('hands a body already read by the auth module parsers to AdminJS, like express-formidable', () => {
    const req = { url: '/admin/api', readableEnded: true, body: { name: 'x' } } as Request;

    controller.handle(req, res, next);

    expect(req).toMatchObject({
      fields: { name: 'x' },
      files: {},
      express_formidable: { parsed: true },
    });
  });

  it('lets AdminJS read a body that is still unread (multipart forms)', () => {
    const req = { url: '/admin/api', readableEnded: false } as Request;

    controller.handle(req, res, next);

    expect(req).not.toHaveProperty('express_formidable');
  });
});
