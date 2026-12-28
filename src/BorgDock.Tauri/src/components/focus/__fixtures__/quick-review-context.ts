import type { PullRequestFileChange } from '@/types';

/**
 * A change that is hard to judge from its diff alone: two small hunks in a
 * file whose helpers and constants the diff leaves out. The patch is git's own
 * for this text. The shop is made up.
 */
export const TOTALS_PATH = 'src/checkout/basket-totals.ts';

export const TOTALS_TEXT = `import { activeCampaigns, type Campaign } from '../campaigns/active-campaigns';
import { formatMoney } from '../money/format-money';
import type { Basket, BasketLine } from './basket';

export type RefusalReason = 'expired' | 'minimum_not_met' | 'already_used' | 'not_started';

export interface AppliedDiscount {
  code: string;
  amount: number;
  label: string;
}

export interface BasketTotals {
  subtotal: number;
  shipping: number;
  discount: AppliedDiscount | null;
  refusal: RefusalReason | null;
  total: number;
}

/** Baskets from this amount ship for free. */
const FREE_SHIPPING_FROM = 5000;
const SHIPPING = 495;

/** Every amount is in cents. */
function lineTotal(line: BasketLine): number {
  return line.price * line.quantity;
}

function subtotalOf(basket: Basket): number {
  return basket.lines.reduce((sum, line) => sum + lineTotal(line), 0);
}

function shippingFor(subtotal: number): number {
  return subtotal >= FREE_SHIPPING_FROM ? 0 : SHIPPING;
}

function normalize(code: string): string {
  return code.trim().toUpperCase();
}

function findCampaign(code: string, storefront: string): Campaign | undefined {
  return activeCampaigns(storefront).find((campaign) => campaign.code === normalize(code));
}

/** Why a code does not count for this basket, or null when it does. */
export function refusalFor(
  campaign: Campaign | undefined,
  basket: Basket,
  now: Date,
): RefusalReason | null {
  if (!campaign || campaign.endsAt < now) return 'expired';
  if (campaign.startsAt > now) return 'not_started';
  if (subtotalOf(basket) < campaign.minimum) return 'minimum_not_met';
  if (campaign.singleUse && basket.usedCodes.includes(campaign.code)) return 'already_used';
  return null;
}

/** A percentage counts over the subtotal; shipping never gets cheaper. */
function amountOff(campaign: Campaign, subtotal: number): number {
  switch (campaign.kind) {
    case 'percentage':
      return Math.round((subtotal * campaign.value) / 100);
    case 'fixed':
      return Math.min(campaign.value, subtotal);
  }
}

function describe(campaign: Campaign): string {
  return campaign.kind === 'percentage'
    ? \`\${campaign.value}% off\`
    : \`\${formatMoney(campaign.value)} off\`;
}

function applyCampaign(campaign: Campaign, subtotal: number): AppliedDiscount {
  return {
    code: campaign.code,
    amount: amountOff(campaign, subtotal),
    label: describe(campaign),
  };
}

/**
 * What the shopper pays. A refused code leaves the basket at its full price
 * and says why, so the discount field can tell the shopper what to do.
 */
export function basketTotals(basket: Basket, now = new Date()): BasketTotals {
  const subtotal = subtotalOf(basket);
  const shipping = shippingFor(subtotal);
  if (!basket.discountCode) {
    return { subtotal, shipping, discount: null, refusal: null, total: subtotal + shipping };
  }

  const campaign = findCampaign(basket.discountCode, basket.storefront);
  const refusal = refusalFor(campaign, basket, now);
  if (!campaign || refusal) {
    return { subtotal, shipping, discount: null, refusal, total: subtotal + shipping };
  }

  const discount = applyCampaign(campaign, subtotal);
  return {
    subtotal,
    shipping,
    discount,
    refusal: null,
    total: subtotal - discount.amount + shipping,
  };
}

/** How much the shopper still has to add before \`campaign\` counts. */
export function missingForMinimum(campaign: Campaign, basket: Basket): number {
  return Math.max(0, campaign.minimum - subtotalOf(basket));
}

/** The line under the total on the checkout page. */
export function shippingNote(totals: BasketTotals): string {
  if (totals.shipping === 0) return 'Free shipping';
  const missing = FREE_SHIPPING_FROM - totals.subtotal;
  return \`Add \${formatMoney(missing)} for free shipping\`;
}

export function sameTotals(a: BasketTotals, b: BasketTotals): boolean {
  return a.total === b.total && a.refusal === b.refusal && a.discount?.code === b.discount?.code;
}
`;

const TOTALS_PATCH = `@@ -50,6 +50,9 @@ export function refusalFor(
   now: Date,
 ): RefusalReason | null {
   if (!campaign || campaign.endsAt < now) return 'expired';
+  if (campaign.startsAt > now) return 'not_started';
+  if (subtotalOf(basket) < campaign.minimum) return 'minimum_not_met';
+  if (campaign.singleUse && basket.usedCodes.includes(campaign.code)) return 'already_used';
   return null;
 }
 
@@ -91,7 +94,7 @@ export function basketTotals(basket: Basket, now = new Date()): BasketTotals {
   const campaign = findCampaign(basket.discountCode, basket.storefront);
   const refusal = refusalFor(campaign, basket, now);
   if (!campaign || refusal) {
-    return { subtotal, shipping, discount: null, refusal: 'expired', total: subtotal + shipping };
+    return { subtotal, shipping, discount: null, refusal, total: subtotal + shipping };
   }
 
   const discount = applyCampaign(campaign, subtotal);`;

export const CONTEXT_FILES: PullRequestFileChange[] = [
  {
    filename: TOTALS_PATH,
    status: 'modified',
    sha: 'totals',
    additions: 4,
    deletions: 1,
    patch: TOTALS_PATCH,
  },
  {
    filename: 'src/checkout/refusal-reasons.ts',
    status: 'added',
    sha: 'reasons',
    additions: 6,
    deletions: 0,
    patch:
      "@@ -0,0 +1,6 @@\n+export const REFUSAL_SENTENCES = {\n+  expired: 'This code ended on {date}.',\n+  minimum_not_met: 'Add {amount} more to use this code.',\n+  already_used: 'You have used this code before.',\n+  not_started: 'This code starts on {date}.',\n+} as const;",
  },
];
