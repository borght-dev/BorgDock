import { describe, expect, it } from 'vitest';
import { planLinksOf } from '../links';

const HUB = 'https://plans.example.com/plan-documents';

describe('planLinksOf', () => {
  it('reads one plan from its heading and its three links', () => {
    const body = [
      'Adds an export for the hours you filtered.',
      '',
      '## Plan: *Export for filtered hour entries*',
      '',
      `**[HTML](${HUB}/AB12-hour-export-plan)** - **[PDF](${HUB}/AB12-hour-export-plan.pdf)** - **[MARKDOWN](${HUB}/AB12-hour-export-plan.md)**`,
    ].join('\r\n');
    expect(planLinksOf(body)).toEqual([
      {
        plan: { origin: 'https://plans.example.com', slug: 'AB12-hour-export-plan', version: null },
        title: 'Export for filtered hour entries',
        url: `${HUB}/AB12-hour-export-plan`,
      },
    ]);
  });

  it('keeps several plans apart, each with its own title, in the order of the text', () => {
    const body = `## Plan: Refunds\n[HTML](${HUB}/refunds)\n## Plan: Basket\n[HTML](${HUB}/basket) [PDF](${HUB}/basket.pdf)`;
    expect(planLinksOf(body).map((link) => [link.plan.slug, link.title])).toEqual([
      ['refunds', 'Refunds'],
      ['basket', 'Basket'],
    ]);
  });

  it('tells two versions of a plan apart', () => {
    const body = `[now](${HUB}/basket) and [before](${HUB}/basket?v=3)`;
    expect(planLinksOf(body).map((link) => link.plan.version)).toEqual([null, 3]);
  });

  it('names a plan without a heading after its address', () => {
    expect(planLinksOf(`See ${HUB}/AB12-hour-export-plan.md.`)).toEqual([
      {
        plan: { origin: 'https://plans.example.com', slug: 'AB12-hour-export-plan', version: null },
        title: 'AB12 hour export plan',
        url: `${HUB}/AB12-hour-export-plan.md`,
      },
    ]);
  });

  it('does not give a plan the title of an earlier section', () => {
    const body = `## Plan: Refunds\n[HTML](${HUB}/refunds)\n## Related\n[HTML](${HUB}/basket)`;
    expect(planLinksOf(body)[1]?.title).toBe('basket');
  });

  it('opens the page in the browser, even when another format is linked first', () => {
    const body = `[PDF](${HUB}/basket.pdf) [MD](${HUB}/basket.md) [HTML](${HUB}/basket)`;
    expect(planLinksOf(body)[0]?.url).toBe(`${HUB}/basket`);
  });

  it('ignores comments, code, plain http and addresses that only look like one', () => {
    const body = [
      `<!-- [HTML](${HUB}/template-example) -->`,
      '```',
      `${HUB}/in-a-code-block`,
      '```',
      '[HTML](http://plans.example.com/plan-documents/basket)',
      `[all](${HUB}/)`,
      `[deeper](${HUB}/basket/history)`,
      `[odd](${HUB}/%2D%2Dhub)`,
      '[other](https://example.com/documents/basket)',
    ].join('\n');
    expect(planLinksOf(body)).toEqual([]);
    expect(planLinksOf('')).toEqual([]);
  });
});
