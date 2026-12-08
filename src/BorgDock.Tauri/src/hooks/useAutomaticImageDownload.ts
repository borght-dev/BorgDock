import { useEffect, useState } from 'react';
import { backgroundDownloadsAllowed } from '@/services/background-downloads';

/** Leave remote images unfetched until we know they can be downloaded automatically. */
export function useAutomaticImageDownload(src: string | undefined): boolean | undefined {
  const [checked, setChecked] = useState<{ src: string; allowed: boolean }>();
  const remote = src && /^(https?:)?\/\//i.test(src) ? src : undefined;
  useEffect(() => {
    if (!remote) return;
    let active = true;
    void backgroundDownloadsAllowed().then((allowed) => {
      if (active) setChecked({ src: remote, allowed });
    });
    return () => {
      active = false;
    };
  }, [remote]);
  return remote ? (checked?.src === remote ? checked.allowed : undefined) : true;
}
