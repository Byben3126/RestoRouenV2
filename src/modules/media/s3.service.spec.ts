import { S3Service } from './s3.service';

describe('S3Service', () => {
  let service: S3Service;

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
  });

  it('presigns a PUT on the key, valid 5 minutes', async () => {
    const url = new URL(await service.getPresignedUploadUrl('o/a.jpg', 'image/jpeg'));

    expect(url.hostname).toBe('test-bucket.s3.eu-west-3.amazonaws.com');
    expect(url.pathname).toBe('/o/a.jpg');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy();
  });

  it('builds the CloudFront URL', () => {
    expect(service.getCloudfrontUrl('o/a.jpg')).toBe('https://cdn.test/o/a.jpg');
  });
});
