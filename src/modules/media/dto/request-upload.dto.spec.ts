import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { RequestUploadDto } from './request-upload.dto';

const MB = 1024 * 1024;

const errorsOf = async (body: object) =>
  (await validate(plainToInstance(RequestUploadDto, body))).map((error) => error.property);

describe('RequestUploadDto', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'])('accepts %s', async (mimeType) => {
    expect(await errorsOf({ mimeType, size: 1234 })).toEqual([]);
  });

  it.each(['image/svg+xml', 'image/gif', 'application/pdf', 'text/html', undefined])(
    'refuses the type %s',
    async (mimeType) => {
      expect(await errorsOf({ mimeType, size: 1234 })).toEqual(['mimeType']);
    },
  );

  it.each([undefined, 0, -1, 1.5, 10 * MB + 1, '1234'])('refuses the size %s', async (size) => {
    expect(await errorsOf({ mimeType: 'image/jpeg', size })).toEqual(['size']);
  });

  it('accepts exactly 10 MB', async () => {
    expect(await errorsOf({ mimeType: 'image/jpeg', size: 10 * MB })).toEqual([]);
  });
});
