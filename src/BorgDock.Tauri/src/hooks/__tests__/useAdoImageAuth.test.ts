import { invoke } from '@tauri-apps/api/core';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdoImageAuth } from '../useAdoImageAuth';

const AUTH = 'Basic ado-fixture';
const ATTACHMENT =
  'https://dev.azure.com/my-org/project/_apis/wit/attachments/123?fileName=proof.png';
const LEGACY_ATTACHMENT = 'https://my-org.visualstudio.com/project/_apis/wit/attachments/456';
const PNG_DATA_URL = 'data:image/png;base64,aW1hZ2U=';

const mockSettings = {
  azureDevOps: {
    organization: 'my-org',
    personalAccessToken: 'test-pat',
    authMethod: 'pat' as 'pat' | 'azCli',
  },
};
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@/stores/settings-store', () => ({
  useSettingsStore: { getState: () => ({ settings: mockSettings }) },
}));

function renderImages(...urls: string[]) {
  const container = document.createElement('div');
  const images = urls.map((url) => {
    const image = document.createElement('img');
    image.src = url;
    container.append(image);
    return image;
  });
  const html = container.innerHTML;
  return { ...renderHook(() => useAdoImageAuth({ current: container }, html)), images };
}

function imageResponse(type = 'image/png') {
  return { ok: true, blob: async () => new Blob(['image'], { type }) };
}

describe('useAdoImageAuth', () => {
  const fetchImage = vi.fn();

  beforeEach(() => {
    mockSettings.azureDevOps.organization = 'my-org';
    mockSettings.azureDevOps.authMethod = 'pat';
    vi.mocked(invoke).mockReset().mockResolvedValue(AUTH);
    vi.stubGlobal('fetch', fetchImage.mockReset());
  });

  afterEach(() => vi.unstubAllGlobals());

  it('displays authenticated attachments as image data URLs', async () => {
    fetchImage.mockResolvedValue(imageResponse('image/png; api-version=7.1'));
    const { images } = renderImages(ATTACHMENT, LEGACY_ATTACHMENT);

    await waitFor(() => {
      for (const image of images) {
        expect(image.src).toBe(PNG_DATA_URL);
        expect(image.style.opacity).toBe('1');
      }
    });
    expect(invoke).toHaveBeenCalledWith('ado_resolve_auth_header', {
      authMethod: 'pat',
      pat: 'test-pat',
    });
    for (const url of [ATTACHMENT, LEGACY_ATTACHMENT]) {
      expect(fetchImage).toHaveBeenCalledWith(
        url,
        expect.objectContaining({ headers: { Authorization: AUTH } }),
      );
    }
    expect(fetchImage).toHaveBeenCalledTimes(2);
  });

  it('authenticates with Azure CLI when configured', async () => {
    mockSettings.azureDevOps.authMethod = 'azCli';
    fetchImage.mockResolvedValue(imageResponse());
    const { images } = renderImages(ATTACHMENT);
    await waitFor(() => expect(images[0]!.src).toBe(PNG_DATA_URL));
    expect(invoke).toHaveBeenCalledWith('ado_resolve_auth_header', {
      authMethod: 'azCli',
      pat: null,
    });
  });

  it('leaves other image sources alone and resolves no credentials for them', async () => {
    const urls = [
      'https://images.example.com/proof.png',
      'https://dev.azure.com.evil.example/my-org/_apis/wit/attachments/123',
      'https://dev.azure.com/other-org/_apis/wit/attachments/123',
      'http://dev.azure.com/my-org/_apis/wit/attachments/123',
      'https://other-org.visualstudio.com/_apis/wit/attachments/123',
      'https://dev.azure.com/my-org/_apis/git/repositories/repo',
      PNG_DATA_URL,
      'blob:http://localhost/example',
    ];
    const { images } = renderImages(...urls);
    await Promise.resolve();
    expect(invoke).not.toHaveBeenCalled();
    expect(fetchImage).not.toHaveBeenCalled();
    expect(images.map((image) => image.src)).toEqual(urls);
  });

  it('leaves attachments alone without a configured organization', () => {
    mockSettings.azureDevOps.organization = '';
    renderImages(ATTACHMENT);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('leaves the original image visible when the response is a sign-in page', async () => {
    fetchImage.mockResolvedValue(imageResponse('text/html'));
    const { images } = renderImages(ATTACHMENT);
    await waitFor(() => expect(images[0]!.style.opacity).toBe('1'));
    expect(images[0]!.src).toBe(ATTACHMENT);
  });

  it('aborts downloads when the work-item content is closed', async () => {
    let finish!: (response: ReturnType<typeof imageResponse>) => void;
    fetchImage.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { images, unmount } = renderImages(ATTACHMENT);
    await waitFor(() => expect(fetchImage).toHaveBeenCalledOnce());
    expect(images[0]!.style.opacity).toBe('0');
    const signal = fetchImage.mock.calls[0]![1].signal as AbortSignal;
    unmount();
    expect(signal.aborted).toBe(true);
    finish(imageResponse());
    expect(images[0]!.src).toBe(ATTACHMENT);
  });
});
