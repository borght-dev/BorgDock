import { useEffect, useState } from 'react';
import {
  publishPreview,
  releasePreview,
  utf8ToBase64,
  withPreviewBridge,
} from '@/services/file-preview';
import type { Loaded } from './useRenderedFile';

const LOADING: Loaded<string> = { status: 'loading' };
const PAGE = 'plan.html';

/** The address a sandboxed frame loads `html` from. It is taken off offer with the caller. */
export function usePlanPage(html: string): Loaded<string> {
  const [state, setState] = useState<{ html: string; page: Loaded<string> } | null>(null);

  useEffect(() => {
    let active = true;
    let published: string | null = null;
    publishPreview(PAGE, [{ path: PAGE, base64: utf8ToBase64(withPreviewBridge(html)) }]).then(
      (url) => {
        if (!active) {
          releasePreview(url);
          return;
        }
        published = url;
        setState({ html, page: { status: 'ready', value: url } });
      },
      (error) => {
        if (!active) return;
        const reason = error instanceof Error ? error.message : String(error);
        setState({ html, page: { status: 'unavailable', reason } });
      },
    );
    return () => {
      active = false;
      if (published) releasePreview(published);
    };
  }, [html]);

  return state?.html === html ? state.page : LOADING;
}
