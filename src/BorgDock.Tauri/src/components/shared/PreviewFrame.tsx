import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { PREVIEW_MESSAGE, type PreviewOrder, readPreviewReport } from '@/services/file-preview';
import './preview-frame.css';

/** A page wider than this is not scaled down further; it scrolls sideways. */
const MAX_PAGE_WIDTH = 2400;

export interface PreviewFrameHandle {
  order: (order: PreviewOrder) => void;
}

interface FrameProps {
  url: string;
  title: string;
  /** Scale a page wider than the pane down to fit it. */
  fit: boolean;
  onScroll: (y: number) => void;
  /** Where the page starts, in its own pixels, once it has loaded. */
  startAt?: number;
  /** The pointer left a page that held the keyboard. */
  onLeave?: () => void;
}

/**
 * One page in a sandboxed frame. `sandbox="allow-scripts"` without
 * `allow-same-origin` runs the page's scripts in an origin of their own:
 * no storage, no cookies, no way to read this window. Everything the frame
 * posts back is read as numbers (`readPreviewReport`).
 */
export const PreviewFrame = forwardRef<PreviewFrameHandle, FrameProps>(function PreviewFrame(
  { url, title, fit, onScroll, startAt = 0, onLeave },
  ref,
) {
  const boxRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  /** The page's own width, measured while the frame was as wide as the pane; null when it fits. */
  const [pageWidth, setPageWidth] = useState<number | null>(null);
  const boxWidth = useRef(0);
  const scrolled = useRef(onScroll);
  scrolled.current = onScroll;

  useEffect(() => {
    const node = boxRef.current;
    if (!node) return;
    const measure = () => {
      const { width, height } = node.getBoundingClientRect();
      // A new pane width starts the measuring over, with the frame back at that width.
      if (Math.abs(width - boxWidth.current) >= 1) setPageWidth(null);
      boxWidth.current = width;
      setBox({ width, height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const report = readPreviewReport(event.data);
      if (!report) return;
      if (report.kind === 'scroll') {
        scrolled.current(report.y);
        return;
      }
      if (Math.abs(report.viewport - boxWidth.current) >= 2) return;
      setPageWidth(
        report.width > report.viewport + 1 ? Math.min(report.width, MAX_PAGE_WIDTH) : null,
      );
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  function order(order: PreviewOrder) {
    // An opaque origin has no address: `*` is the only target that reaches it.
    frameRef.current?.contentWindow?.postMessage({ [PREVIEW_MESSAGE]: order }, '*');
  }
  useImperativeHandle(ref, () => ({ order }));

  const scaled = fit && pageWidth !== null && box.width > 0;
  const scale = scaled ? box.width / pageWidth : 1;
  return (
    <div
      ref={boxRef}
      className="bd-rendered-frame"
      onMouseLeave={() => {
        if (document.activeElement !== frameRef.current) return;
        frameRef.current?.blur();
        onLeave?.();
      }}
    >
      {box.width > 0 && (
        <iframe
          ref={frameRef}
          src={url}
          title={title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          onLoad={() => {
            if (startAt > 0) order({ kind: 'scrollTo', y: startAt });
          }}
          style={{
            width: scaled ? pageWidth : box.width,
            height: box.height / scale,
            transform: scaled ? `scale(${scale})` : undefined,
          }}
        />
      )}
    </div>
  );
});
