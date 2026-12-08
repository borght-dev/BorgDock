import { invoke } from '@tauri-apps/api/core';
import { type RefObject, useEffect } from 'react';
import { createLogger } from '@/services/logger';
import { useSettingsStore } from '@/stores/settings-store';

const log = createLogger('ado-images');
const ATTACHMENT_PATH = /\/_apis\/wit\/attachments\/[^/]+\/?$/i;

function attachmentUrl(src: string, org: string): URL | null {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !ATTACHMENT_PATH.test(url.pathname)
  ) {
    return null;
  }

  const sameOrg =
    url.hostname === 'dev.azure.com'
      ? url.pathname.split('/')[1]?.toLowerCase() === org
      : url.hostname === `${org}.visualstudio.com`;
  return sameOrg ? url : null;
}

async function loadImage(url: URL, authHeader: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url.href, {
    headers: { Authorization: authHeader },
    redirect: 'error',
    signal,
  });
  if (!response.ok) throw new Error(`ADO attachment returned HTTP ${response.status}`);

  const blob = await response.blob();
  const mimeType = blob.type.split(';', 1)[0]?.trim();
  if (!mimeType?.startsWith('image/')) throw new Error('ADO attachment response was not an image');

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob.slice(0, blob.size, mimeType));
  });
}

/** Inline protected ADO attachments as image data URLs that the packaged webview can display. */
export function useAdoImageAuth(containerRef: RefObject<HTMLElement | null>, htmlContent?: string) {
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !htmlContent) return;

    const ado = useSettingsStore.getState().settings.azureDevOps;
    const org = (ado.organization ?? '').trim().toLowerCase();
    if (!org) return;
    const attachments = Array.from(el.querySelectorAll('img')).flatMap((img) => {
      const url = attachmentUrl(img.getAttribute('src') ?? '', org);
      return url ? [{ img, url }] : [];
    });
    if (attachments.length === 0) return;

    const controller = new AbortController();
    const { signal } = controller;

    void invoke<string>('ado_resolve_auth_header', {
      authMethod: ado.authMethod,
      pat: ado.authMethod === 'pat' ? (ado.personalAccessToken ?? '') : null,
    })
      .then((authHeader) => {
        if (signal.aborted) return;

        for (const { img, url } of attachments) {
          img.style.opacity = '0';
          img.style.transition = 'opacity 0.2s';
          void loadImage(url, authHeader, signal)
            .then((src) => {
              if (!signal.aborted) img.src = src;
            })
            .catch((error) => {
              if (!signal.aborted)
                log.debug('Could not load work item image', { error: String(error) });
            })
            .finally(() => {
              if (!signal.aborted) img.style.opacity = '1';
            });
        }
      })
      .catch((error) => {
        if (!signal.aborted)
          log.debug('Could not authenticate work item images', { error: String(error) });
      });

    return () => controller.abort();
  }, [containerRef, htmlContent]);
}
