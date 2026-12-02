import type { DiffFile, PullRequest } from '@/types';

/**
 * A made-up shop ("acme") whose refund code is changed in a pull request,
 * with the review guide a summary agent could write for it. Everything here
 * is invented: code, people, commits and findings.
 */
export const REFUND_HEAD = '9c41e7a2b6d0f3c8e5a14b7d9f02c6e8a3b5d7f1';

function file(
  filename: string,
  status: DiffFile['status'],
  patch: string | undefined,
  extra: Partial<DiffFile> = {},
): DiffFile {
  const lines = (patch ?? '').split('\n');
  return {
    filename,
    status,
    patch,
    additions: lines.filter((l) => l.startsWith('+')).length,
    deletions: lines.filter((l) => l.startsWith('-')).length,
    isBinary: false,
    isTruncated: false,
    sha: filename,
    ...extra,
  };
}

const LOCK_LINES = Array.from(
  { length: 160 },
  (_, i) => `+  acme-dep-${i}@1.${i}.0:\n+    resolution: {integrity: sha512-${'x'.repeat(40)}}`,
).join('\n');

export const REFUND_FILES: DiffFile[] = [
  file(
    'src/refunds/calculate.ts',
    'modified',
    [
      '@@ -1,4 +1,5 @@',
      " import { Money, sum } from '../money';",
      " import type { Order, RefundRequest } from '../orders/types';",
      "-import { lineRemaining, refundableLines } from './refundable-lines';",
      "+import { allocateShipping } from './allocate-shipping';",
      "+import { lineRemaining } from './refundable-lines';",
      ' ',
      '@@ -136,5 +137,9 @@ export function refundableTotal',
      " /** What a refund request may return, in the order's currency. */",
      ' export function refundableTotal(order: Order, request: RefundRequest): Money {',
      '-  const lines = refundableLines(order).filter((l) => request.lineIds.includes(l.id));',
      '-  return sum(lines.map(lineRemaining));',
      '+  const remaining = sum(order.lines.map(lineRemaining));',
      '+  const shipped = order.lines.filter((l) => l.shippedQty > 0);',
      '+  const lines = order.lines.filter((l) => request.lineIds.includes(l.id));',
      '+  const requested = sum(lines.map(lineRemaining));',
      '+  const shipping = allocateShipping(order, shipped, request);',
      '+  return Money.min(requested.plus(shipping), remaining.plus(order.shippingTotal));',
      ' }',
    ].join('\n'),
  ),
  file(
    'src/refunds/allocate-shipping.ts',
    'added',
    [
      '@@ -0,0 +1,10 @@',
      "+import { Money } from '../money';",
      "+import type { Order, OrderLine, RefundRequest } from '../orders/types';",
      '+',
      '+/** Shipping a refund returns: an equal share per shipped line. */',
      '+export function allocateShipping(order: Order, shipped: OrderLine[], request: RefundRequest): Money {',
      '+  if (!request.includeShipping || shipped.length === 0) return Money.zero(order.currency);',
      '+  const perLine = Math.round(order.shippingTotal.cents / shipped.length);',
      '+  const picked = shipped.filter((l) => request.lineIds.includes(l.id));',
      '+  return Money.fromCents(perLine * picked.length, order.currency);',
      '+}',
    ].join('\n'),
  ),
  file(
    'src/api/refunds.controller.ts',
    'modified',
    [
      '@@ -54,6 +54,8 @@ export async function createRefund',
      '   const refundable = refundableTotal(order, body);',
      '   const requested = Money.of(body.amount, order.currency);',
      '   if (requested.gt(refundable)) {',
      "-    return reply.code(400).send({ error: 'amount_exceeds_refundable' });",
      '+    return reply',
      '+      .code(422)',
      "+      .send({ error: 'amount_exceeds_refundable', refundable: refundable.toJSON() });",
      '   }',
      '   return refunds.create(order, requested, body);',
    ].join('\n'),
  ),
  file(
    'src/refunds/__tests__/calculate.test.ts',
    'modified',
    [
      "@@ -96,3 +96,40 @@ describe('refundableTotal'",
      '     expect(refundableTotal(order, all(order))).toEqual(eur(84.5));',
      '   });',
      ' ',
      "+  describe('partly shipped orders', () => {",
      "+    it('refunds only the lines picked', () => {",
      '+      const order = orderWith([shipped(2, 19.99), unshipped(1, 5)]);',
      '+      expect(refundableTotal(order, pick(order, 0))).toEqual(eur(39.98));',
      '+    });',
      "+    it('splits shipping over two shipped lines', () => {",
      '+      const order = orderWith([shipped(1, 10), shipped(1, 10)], { shipping: 4.99 });',
      '+      expect(refundableTotal(order, pick(order, 0, { shipping: true }))).toEqual(eur(12.5));',
      '+    });',
      '+  });',
      '+',
      "+  describe('shipping', () => {",
      "+    it('returns none when the request leaves it out', () => {",
      '+      const order = orderWith([shipped(1, 10)], { shipping: 4.99 });',
      '+      expect(refundableTotal(order, pick(order, 0))).toEqual(eur(10));',
      '+    });',
      "+    it('returns none when nothing shipped', () => {",
      '+      const order = orderWith([unshipped(2, 10)], { shipping: 4.99 });',
      '+      expect(refundableTotal(order, pick(order, 0, { shipping: true }))).toEqual(eur(20));',
      '+    });',
      "+    it('returns all of it for the one shipped line', () => {",
      '+      const order = orderWith([shipped(1, 10)], { shipping: 4.99 });',
      '+      expect(refundableTotal(order, pick(order, 0, { shipping: true }))).toEqual(eur(14.99));',
      '+    });',
      "+    it('never returns more than was paid', () => {",
      '+      const order = orderWith([shipped(1, 10)], { shipping: 4.99, refunded: 10 });',
      '+      expect(refundableTotal(order, pick(order, 0, { shipping: true }))).toEqual(eur(4.99));',
      '+    });',
      "+    it('keeps the currency of the order', () => {",
      "+      const order = orderWith([shipped(1, 10)], { currency: 'GBP' });",
      "+      expect(refundableTotal(order, pick(order, 0)).currency).toBe('GBP');",
      '+    });',
      "+    it('refunds a line once', () => {",
      '+      const order = orderWith([shipped(1, 10, { refunded: 1 })]);',
      '+      expect(refundableTotal(order, pick(order, 0))).toEqual(eur(0));',
      '+    });',
      '+  });',
    ].join('\n'),
  ),
  file(
    'db/migrations/20261108_refund_shipping.sql',
    'added',
    [
      '@@ -0,0 +1,3 @@',
      '+-- Refunds can now return part of the shipping.',
      '+ALTER TABLE refunds',
      '+  ADD COLUMN shipping_cents integer NULL;',
    ].join('\n'),
  ),
  file(
    'pnpm-lock.yaml',
    'modified',
    `@@ -1,2 +1,320 @@\n ${'lockfileVersion: 9.0'}\n${LOCK_LINES}`,
  ),
];

export function refundPr(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number: 4821,
    title: 'Split refund calculation for partly shipped orders',
    headRef: 'feat/partial-refunds',
    headSha: REFUND_HEAD,
    baseRef: 'main',
    authorLogin: 'mira-k',
    authorAvatarUrl: 'https://example.com/avatar.png',
    state: 'open',
    createdAt: '2026-11-09T09:00:00Z',
    updatedAt: '2026-11-11T09:00:00Z',
    isDraft: false,
    mergeable: true,
    htmlUrl: 'https://github.com/acme/shop/pull/4821',
    body: 'Refunds for orders that shipped in parts.\n\nShipping is returned per shipped line.',
    repoOwner: 'acme',
    repoName: 'shop',
    reviewStatus: 'none',
    commentCount: 0,
    labels: [],
    additions: REFUND_FILES.reduce((n, f) => n + f.additions, 0),
    deletions: REFUND_FILES.reduce((n, f) => n + f.deletions, 0),
    changedFiles: REFUND_FILES.length,
    commitCount: 5,
    requestedReviewers: [],
    ...overrides,
  };
}

/** The review guide the summary agent writes for the refunds PR. */
export const REFUND_GUIDE = {
  summary:
    'Refunds can now return part of the shipping, and orders that shipped in parts refund only the lines picked.',
  chapters: [
    {
      title: 'Shipping share per line',
      intent: 'Splits the shipping a refund returns over the shipped lines.',
      check: 'Rounding when the share does not divide evenly.',
      files: [
        { path: 'db/migrations/20261108_refund_shipping.sql', why: 'stores the shipping refunded' },
        { path: 'src/refunds/allocate-shipping.ts', why: 'the per-line share' },
      ],
    },
    {
      title: 'Refund total',
      intent: 'What a request may return, capped by what is left.',
      check: 'Which lines a request may name.',
      files: [
        { path: 'src/refunds/calculate.ts', why: 'adds shipping, picks lines' },
        { path: 'src/refunds/__tests__/calculate.test.ts', why: 'partly shipped cases' },
      ],
    },
    {
      title: 'API answer',
      intent: 'Over-refunds say how much is refundable.',
      check: '',
      files: [{ path: 'src/api/refunds.controller.ts', why: '422 with the refundable amount' }],
    },
  ],
  breaks: [
    {
      title: 'Refunds that name a cancelled line',
      because:
        'refundableTotal now picks the requested lines from order.lines instead of the refundable ones, so a cancelled line counts toward what a request may return.',
      file: 'src/refunds/calculate.ts',
      quote: 'const lines = order.lines.filter((l) => request.lineIds.includes(l.id));',
    },
    {
      title: 'Clients that expect a 400',
      because:
        'An over-refund now answers 422. A client that checks for 400 shows its generic error instead of the amount.',
      file: 'src/api/refunds.controller.ts',
      quote: "return reply.code(400).send({ error: 'amount_exceeds_refundable' });",
    },
    {
      title: 'Shipping refunded twice',
      because:
        'Nothing records the shipping a refund already returned, so a second request with shipping returns it again.',
      file: 'src/refunds/allocate-shipping.ts',
      quote: 'const refundedShipping = order.refunds.shippingCents;',
    },
  ],
};
