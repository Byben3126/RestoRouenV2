import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { getRepositoryToken } from '@mikro-orm/nestjs';

import { Media, MediaStatus } from './entities/media.entity';
import { MediaService } from './media.service';
import { S3Service } from './s3.service';

describe('MediaService', () => {
  let service: MediaService;

  const mockEm = { flush: jest.fn() };
  const mockRepo = {
    create: jest.fn((data: Partial<Media>) => ({ id: 'media-1', ...data })),
    findOne: jest.fn(),
    getEntityManager: jest.fn(() => mockEm),
  };
  const mockS3 = {
    getPresignedUploadUrl: jest.fn().mockResolvedValue('https://s3.test/upload'),
    getCloudfrontUrl: jest.fn((key: string) => `https://cdn.test/${key}`),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MediaService,
        { provide: getRepositoryToken(Media), useValue: mockRepo },
        { provide: S3Service, useValue: mockS3 },
      ],
    }).compile();

    service = module.get(MediaService);
  });

  describe('requestUpload', () => {
    it('stores a pending media under the owner and returns an upload URL', async () => {
      const result = await service.requestUpload('owner-1', { mimeType: 'image/webp', size: 1234 });

      const created = mockRepo.create.mock.calls[0][0];
      expect(created).toMatchObject({ ownerId: 'owner-1', mimeType: 'image/webp', size: 1234 });
      expect(created.key).toMatch(/^owner-1\/[0-9a-f-]{36}\.webp$/);
      expect(mockEm.flush).toHaveBeenCalled();
      expect(mockS3.getPresignedUploadUrl).toHaveBeenCalledWith(created.key, 'image/webp');
      expect(result).toEqual({ mediaId: 'media-1', uploadUrl: 'https://s3.test/upload' });
    });

    it('gives a different key to each upload', async () => {
      await service.requestUpload('owner-1', { mimeType: 'image/png', size: 1 });
      await service.requestUpload('owner-1', { mimeType: 'image/png', size: 1 });

      const [first, second] = mockRepo.create.mock.calls.map(([data]) => data.key);
      expect(first).not.toBe(second);
    });
  });

  describe('confirm', () => {
    it('looks only for a pending media of the owner', async () => {
      mockRepo.findOne.mockResolvedValue(null);

      await expect(service.confirm('owner-1', 'media-1')).rejects.toThrow(NotFoundException);
      expect(mockRepo.findOne).toHaveBeenCalledWith({
        id: 'media-1',
        ownerId: 'owner-1',
        status: MediaStatus.PENDING,
      });
      expect(mockEm.flush).not.toHaveBeenCalled();
    });

    it('confirms the media and returns its CloudFront URL', async () => {
      const media = { key: 'owner-1/a.jpg', status: MediaStatus.PENDING };
      mockRepo.findOne.mockResolvedValue(media);

      const result = await service.confirm('owner-1', 'media-1');

      expect(media.status).toBe(MediaStatus.CONFIRMED);
      expect(mockEm.flush).toHaveBeenCalled();
      expect(result).toEqual({ url: 'https://cdn.test/owner-1/a.jpg' });
    });
  });
});
