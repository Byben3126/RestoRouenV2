import { DeleteObjectsCommand, HeadObjectCommand, NotFound } from '@aws-sdk/client-s3';

import { S3Service } from './s3.service';

describe('S3Service', () => {
  let service: S3Service;
  let send: jest.SpyInstance;

  beforeAll(() => {
    Object.assign(process.env, {
      AWS_REGION: 'eu-west-3',
      AWS_ACCESS_KEY_ID: 'test-key',
      AWS_SECRET_ACCESS_KEY: 'test-secret',
      S3_BUCKET: 'test-bucket',
      CLOUDFRONT_DOMAIN: 'cdn.test',
    });
  });

  beforeEach(() => {
    service = new S3Service();
    send = jest.spyOn((service as unknown as { client: { send: () => unknown } }).client, 'send');
  });

  afterEach(() => jest.restoreAllMocks());

  describe('getPresignedUploadUrl', () => {
    it('signs the size and the type, without a checksum of an empty body', async () => {
      const url = new URL(await service.getPresignedUploadUrl('o/a.jpg', 'image/jpeg', 1234));

      expect(url.hostname).toBe('test-bucket.s3.eu-west-3.amazonaws.com');
      expect(url.pathname).toBe('/o/a.jpg');
      expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
      expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
      expect(url.searchParams.has('x-amz-checksum-crc32')).toBe(false);
    });
  });

  describe('exists', () => {
    it('is true when the object is found', async () => {
      send.mockResolvedValue({});

      await expect(service.exists('o/a.jpg')).resolves.toBe(true);
      const [command] = send.mock.calls[0] as [HeadObjectCommand];
      expect(command).toBeInstanceOf(HeadObjectCommand);
      expect(command.input).toEqual({ Bucket: 'test-bucket', Key: 'o/a.jpg' });
    });

    it('is false when the object is missing', async () => {
      send.mockRejectedValue(new NotFound({ message: 'Not Found', $metadata: {} }));

      await expect(service.exists('o/a.jpg')).resolves.toBe(false);
    });

    it('throws other errors', async () => {
      send.mockRejectedValue(new Error('Access Denied'));

      await expect(service.exists('o/a.jpg')).rejects.toThrow('Access Denied');
    });
  });

  describe('deleteMany', () => {
    it('deletes by batches of 1000 keys', async () => {
      send.mockResolvedValue({});
      const keys = Array.from({ length: 2500 }, (_, i) => `o/${i}.jpg`);

      await service.deleteMany(keys);

      const commands = send.mock.calls.map(([command]) => command as DeleteObjectsCommand);
      expect(commands.map((c) => c.input.Delete?.Objects?.length)).toEqual([1000, 1000, 500]);
      expect(commands[0].input.Bucket).toBe('test-bucket');
      expect(commands[2].input.Delete?.Objects?.at(-1)).toEqual({ Key: 'o/2499.jpg' });
    });

    it('throws when S3 reports an error on a key', async () => {
      send.mockResolvedValue({ Errors: [{ Key: 'o/1.jpg', Code: 'AccessDenied' }] });

      await expect(service.deleteMany(['o/1.jpg'])).rejects.toThrow('o/1.jpg AccessDenied');
    });
  });

  it('builds the CloudFront URL', () => {
    expect(service.getCloudfrontUrl('o/a.jpg')).toBe('https://cdn.test/o/a.jpg');
  });
});
