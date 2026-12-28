import { describe, expect, it } from 'vitest';
import { remarkPlanLinks } from '../relative-links';

function resolved(url: string): string | undefined {
  const link = { type: 'link', url };
  remarkPlanLinks({ base: 'https://plans.example.com/plan-documents/basket' })({
    type: 'root',
    children: [{ type: 'paragraph', children: [link] }],
  });
  return link.url;
}

describe('remarkPlanLinks', () => {
  it('points a link to a neighbouring plan at the hub', () => {
    expect(resolved('refunds.html')).toBe('https://plans.example.com/plan-documents/refunds.html');
    expect(resolved('/plans')).toBe('https://plans.example.com/plans');
  });

  it('leaves other links as they are', () => {
    for (const url of [
      'https://example.com/a',
      'mailto:a@example.com',
      '#steps',
      '//example.com/a',
    ])
      expect(resolved(url)).toBe(url);
  });
});
