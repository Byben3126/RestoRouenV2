import { Test, TestingModule } from '@nestjs/testing';

import { MediaController } from './media.controller';
import { MediaService } from './media.service';

describe('MediaController', () => {
  let controller: MediaController;

  const mockMediaService = { requestUpload: jest.fn(), confirm: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MediaController],
      providers: [{ provide: MediaService, useValue: mockMediaService }],
    }).compile();

    controller = module.get(MediaController);
  });

  it('requests an upload for the current owner', async () => {
    const dto = { mimeType: 'image/jpeg' as const, size: 1234 };
    mockMediaService.requestUpload.mockResolvedValue({ mediaId: 'm1', uploadUrl: 'u' });

    await expect(controller.requestUpload('owner-1', dto)).resolves.toEqual({
      mediaId: 'm1',
      uploadUrl: 'u',
    });
    expect(mockMediaService.requestUpload).toHaveBeenCalledWith('owner-1', dto);
  });

  it('confirms the media of the current owner', async () => {
    mockMediaService.confirm.mockResolvedValue({ url: 'https://cdn.test/a.jpg' });

    await expect(controller.confirm('owner-1', 'm1')).resolves.toEqual({
      url: 'https://cdn.test/a.jpg',
    });
    expect(mockMediaService.confirm).toHaveBeenCalledWith('owner-1', 'm1');
  });
});
