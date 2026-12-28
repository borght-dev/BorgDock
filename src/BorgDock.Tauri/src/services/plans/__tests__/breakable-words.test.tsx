import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown } from '@/components/shared/Markdown';
import { rehypeBreakableWords } from '../breakable-words';

const PLUGINS = [rehypeBreakableWords];
function page(markdown: string): HTMLElement {
  return render(<Markdown rehypePlugins={PLUGINS}>{markdown}</Markdown>).container;
}

describe('rehypeBreakableWords', () => {
  it('lets a path break after its separators and inside a compound name', () => {
    const text = page('See checkout/basket-totals/DiscountReason.test.tsx now').querySelector('p')!;
    expect(text.innerHTML).toBe(
      'See checkout/<wbr>basket-<wbr>totals/<wbr>Discount<wbr>Reason.<wbr>test.<wbr>tsx now',
    );
    expect(text.textContent).toBe('See checkout/basket-totals/DiscountReason.test.tsx now');
  });

  it('does the same for code and in a table', () => {
    const cells = page(
      '| File | Test |\n| --- | --- |\n| `checkout/basket-totals.test.ts` | A_refused_code_never_makes_shipping_cheaper |',
    ).querySelectorAll('td');
    expect(cells[0]!.querySelectorAll('code wbr')).toHaveLength(4);
    expect(cells[1]!.querySelectorAll('wbr')).toHaveLength(6);
  });

  it('leaves ordinary words, short names and code blocks alone', () => {
    const plain = page(
      'Not internationalisation, `minimum_not_met` or `refusalFor`.\n\n```ts\nconst total = basket.discounts.campaign.subtotal.value;\n```',
    );
    expect(plain.querySelector('wbr')).toBeNull();
  });
});
