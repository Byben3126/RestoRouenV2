import { Test, TestingModule } from '@nestjs/testing';

import { MikroORM } from '@mikro-orm/core';

import { MediaPurgeTask } from './media-purge.task';
import { MediaService } from './media.service';

describe('MediaPurgeTask', () => {
  let task: MediaPurgeTask;

  const mockMediaService = { purgeOrphans: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MediaPurgeTask,
        { provide: MikroORM, useValue: { em: { fork: jest.fn() } } },
        { provide: MediaService, useValue: mockMediaService },
      ],
    }).compile();

    task = module.get(MediaPurgeTask);
  });

  it('purges the orphan medias', async () => {
    mockMediaService.purgeOrphans.mockResolvedValue(3);

    await task.purgeOrphans();

    expect(mockMediaService.purgeOrphans).toHaveBeenCalled();
  });

  it('does not throw when the purge fails', async () => {
    mockMediaService.purgeOrphans.mockRejectedValue(new Error('S3 down'));

    await expect(task.purgeOrphans()).resolves.toBeUndefined();
  });
});
