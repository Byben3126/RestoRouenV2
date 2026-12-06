import { BadRequestException, NotFoundException } from '@nestjs/common';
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
    findOrphansCreatedBefore: jest.fn(),
    nativeDelete: jest.fn(),
    getEntityManager: jest.fn(() => mockEm),
  };
  const mockS3 = {
    getPresignedUploadUrl: jest.fn().mockResolvedValue('https://s3.test/upload'),
    exists: jest.fn(),
    deleteMany: jest.fn(),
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
    it.each([
      ['image/jpeg', 'jpg'],
      ['image/png', 'png'],
      ['image/webp', 'webp'],
    ] as const)(
      'stores a pending %s media under the owner with a .%s key',
      async (mimeType, ext) => {
        const result = await service.requestUpload('owner-1', { mimeType, size: 1234 });

        const created = mockRepo.create.mock.calls[0][0];
        expect(created).toMatchObject({ ownerId: 'owner-1', mimeType, size: 1234 });
        expect(created.key).toMatch(new RegExp(`^owner-1/[0-9a-f-]{36}\\.${ext}$`));
        expect(mockEm.flush).toHaveBeenCalled();
        expect(mockS3.getPresignedUploadUrl).toHaveBeenCalledWith(created.key, mimeType, 1234);
        expect(result).toEqual({ mediaId: 'media-1', uploadUrl: 'https://s3.test/upload' });
      },
    );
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
    });

    it('refuses a media whose file is not on S3', async () => {
      const media = { key: 'owner-1/a.jpg', status: MediaStatus.PENDING };
      mockRepo.findOne.mockResolvedValue(media);
      mockS3.exists.mockResolvedValue(false);

      await expect(service.confirm('owner-1', 'media-1')).rejects.toThrow(BadRequestException);
      expect(media.status).toBe(MediaStatus.PENDING);
      expect(mockEm.flush).not.toHaveBeenCalled();
    });

    it('confirms the media and returns its CloudFront URL', async () => {
      const media = { key: 'owner-1/a.jpg', status: MediaStatus.PENDING };
      mockRepo.findOne.mockResolvedValue(media);
      mockS3.exists.mockResolvedValue(true);

      const result = await service.confirm('owner-1', 'media-1');

      expect(mockS3.exists).toHaveBeenCalledWith('owner-1/a.jpg');
      expect(media.status).toBe(MediaStatus.CONFIRMED);
      expect(mockEm.flush).toHaveBeenCalled();
      expect(result).toEqual({ url: 'https://cdn.test/owner-1/a.jpg' });
    });
  });

  describe('purgeOrphans', () => {
    it('looks for orphans created more than 24 hours ago', async () => {
      mockRepo.findOrphansCreatedBefore.mockResolvedValue([]);
      const now = Date.now();

      await service.purgeOrphans();

      const [before] = mockRepo.findOrphansCreatedBefore.mock.calls[0] as [Date];
      expect(now - before.getTime()).toBeGreaterThanOrEqual(24 * 60 * 60 * 1000);
      expect(now - before.getTime()).toBeLessThan(24 * 60 * 60 * 1000 + 1000);
    });

    it('does nothing when there is no orphan', async () => {
      mockRepo.findOrphansCreatedBefore.mockResolvedValue([]);

      await expect(service.purgeOrphans()).resolves.toBe(0);
      expect(mockS3.deleteMany).not.toHaveBeenCalled();
      expect(mockRepo.nativeDelete).not.toHaveBeenCalled();
    });

    it('deletes the files from S3, then the rows', async () => {
      mockRepo.findOrphansCreatedBefore.mockResolvedValue([
        { id: 'm1', key: 'o/1.jpg' },
        { id: 'm2', key: 'o/2.png' },
      ]);
      mockRepo.nativeDelete.mockResolvedValue(2);

      await expect(service.purgeOrphans()).resolves.toBe(2);
      expect(mockS3.deleteMany).toHaveBeenCalledWith(['o/1.jpg', 'o/2.png']);
      expect(mockRepo.nativeDelete).toHaveBeenCalledWith({ id: { $in: ['m1', 'm2'] } });
      expect(mockS3.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
        mockRepo.nativeDelete.mock.invocationCallOrder[0],
      );
    });

    it('keeps the rows when S3 fails', async () => {
      mockRepo.findOrphansCreatedBefore.mockResolvedValue([{ id: 'm1', key: 'o/1.jpg' }]);
      mockS3.deleteMany.mockRejectedValueOnce(new Error('S3 down'));

      await expect(service.purgeOrphans()).rejects.toThrow('S3 down');
      expect(mockRepo.nativeDelete).not.toHaveBeenCalled();
    });
  });
});
