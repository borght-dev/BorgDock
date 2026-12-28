import type { PlanLink } from '@/services/plans/links';

const HUB = 'https://plans.example.com/plan-documents';

export const DISCOUNT_PLAN: PlanLink = {
  plan: { origin: 'https://plans.example.com', slug: 'AB482-discount-refusals', version: null },
  title: 'Tell shoppers why a discount code was refused',
  url: `${HUB}/AB482-discount-refusals`,
};

export const REFUND_PLAN: PlanLink = {
  plan: { origin: 'https://plans.example.com', slug: 'refund-window', version: 2 },
  title: 'Refund window per country',
  url: `${HUB}/refund-window?v=2`,
};

/** A pull request description with the plan as the plan tool writes it. */
export const PLAN_BODY = `The API now returns a reason, and the discount field shows a sentence for it.

## Plan: *${DISCOUNT_PLAN.title}*

**[HTML](${DISCOUNT_PLAN.url})** - **[PDF](${DISCOUNT_PLAN.url}.pdf)** - **[MARKDOWN](${DISCOUNT_PLAN.url}.md)**
`;

export const PLAN_MARKDOWN = `# Tell shoppers why a discount code was refused

Every refused code says "This code is not valid". The API will return a reason, and the discount field shows one sentence for it.

- Work item: AB#482, priority 2
- Not to be confused with the [refund window](refund-window.html)

## Decisions

- The API returns a **reason**, never a sentence. The storefront owns the words.
- A refused code leaves the basket at its full price.
- Shipping never gets cheaper because of a refused code.

## Reasons

| Reason | When | What the shopper reads |
| --- | --- | --- |
| \`expired\` | The campaign has ended | This code ended on 4 May. |
| \`not_started\` | The campaign starts later | This code starts on 1 June. |
| \`minimum_not_met\` | The basket is too small | Add €12.50 to use this code. |
| \`already_used\` | Single use, same account | You already used this code. |

## Steps

1. Add \`refusalFor\` to \`checkout/basket-totals.ts\`. It takes the campaign, the basket and the time.
2. Return the reason next to the total.
3. Show the sentence in the discount field.

\`\`\`ts
export function refusalFor(campaign: Campaign | null, basket: Basket, now: Date): RefusalReason | null
\`\`\`

### Order of the checks

A code can fail more than one check. The first one in the table wins, so a shopper is never told to add to the basket for a campaign that has ended.

## Files

| File | Change |
| --- | --- |
| \`storefront/src/checkout/discounts/DiscountRefusalReasonMessage.tsx\` | One sentence per reason |
| \`storefront/src/checkout/discounts/__tests__/DiscountRefusalReasonMessage.integration.test.tsx\` | One case per reason |
| \`checkout/basket-totals.ts\` | \`refusalFor\` |

## Tests

- One case per reason in \`basket-totals.test.ts\`.
- The basket total stays the same for every refused code.
- A shopper without an account never gets \`already_used\`.

## Not in this change

Combining codes, and codes per customer group.
`;

export const PLAN_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Discount refusals</title><style>
body{margin:0;background:#fbfaf6;color:#23211c;font:15px/1.6 system-ui,sans-serif}
main{width:1080px;display:grid;grid-template-columns:230px 1fr;gap:34px;padding:34px 40px}
nav{font-size:13.5px;line-height:2.1;color:#7a7466;border-right:1px solid #e6e1d3}nav b{color:#0f766e}
h1{font:600 31px/1.2 Georgia,serif;margin:10px 0}h2{font:600 20px Georgia,serif;margin:28px 0 10px}
.tag{background:#0f766e;color:#fff;border-radius:4px;font-size:11px;padding:3px 9px;letter-spacing:.05em}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.cards div{border:1px solid #e6e1d3;border-radius:10px;background:#fff;padding:12px 14px;font-size:13.5px}.cards b{display:block;font-size:15px}
table{border-collapse:collapse;width:100%;font-size:14px;background:#fff}td,th{border:1px solid #e6e1d3;padding:8px 12px;text-align:left}
</style></head><body><main>
<nav><b>Overview</b><br>Steps<br>Reasons<br>Decisions<br>Not in this change</nav>
<div><span class="tag">PLAN</span><h1>Tell shoppers why a discount code was refused</h1>
<p>The API returns a reason, and the discount field shows one sentence for it.</p>
<h2>Steps</h2><div class="cards"><div><b>1 · Rules</b>refusalFor decides why a code does not count.</div><div><b>2 · API</b>The reason travels next to the total.</div><div><b>3 · Field</b>One sentence per reason.</div></div>
<h2>Reasons</h2><table><tr><th>Reason</th><th>When</th></tr><tr><td>expired</td><td>The campaign has ended</td></tr><tr><td>not_started</td><td>It starts later</td></tr><tr><td>minimum_not_met</td><td>The basket is too small</td></tr><tr><td>already_used</td><td>Single use, same account</td></tr></table>
<h2>Decisions</h2><p>The storefront owns the words. A refused code leaves the basket at its full price, and shipping never gets cheaper.</p>
<h2>Not in this change</h2><p>Combining codes, and codes per customer group.</p></div>
</main></body></html>`;
