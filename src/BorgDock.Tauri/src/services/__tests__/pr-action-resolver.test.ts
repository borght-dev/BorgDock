import { describe, expect, it } from 'vitest';
import { changesPushedOn, FIXTURE_ME, listPr } from '@/components/pr/__fixtures__/pr-list-data';
import { workbenchPrimaryAction } from '../pr-action-resolver';

describe('workbenchPrimaryAction with a shared CI failure', () => {
  const red = listPr({
    number: 7,
    title: 'Waits on my review, red from master',
    repo: 'acme/app',
    author: 'mira',
    requestedReviewers: [FIXTURE_ME],
    reviewStatus: 'pending',
    checks: { total: 6, fail: 1 },
  });

  it('hides the review of a red PR whose failure may be its own', () => {
    expect(red.overallStatus).toBe('red');
    expect(workbenchPrimaryAction(red, FIXTURE_ME)).toBeNull();
  });

  it("offers the review when no failed check is the PR's doing", () => {
    expect(workbenchPrimaryAction(red, FIXTURE_ME, [], { failureNotCaused: true })).toBe('review');
  });

  it('never offers Merge on red checks, caused or not', () => {
    const approved = {
      ...red,
      pullRequest: {
        ...red.pullRequest,
        reviewStatus: 'approved' as const,
        requestedReviewers: [],
      },
    };
    expect(workbenchPrimaryAction(approved, FIXTURE_ME, [], { failureNotCaused: true })).toBeNull();
  });
});

describe('workbenchPrimaryAction after changes were pushed', () => {
  const pushed = (spec: { checks?: { total: number; fail?: number }; mergeable?: boolean } = {}) =>
    changesPushedOn(
      listPr({ number: 8, title: 'Fixed what I asked', repo: 'acme/app', author: 'mira', ...spec }),
    );

  it('offers Review for my re-review', () => {
    expect(workbenchPrimaryAction(pushed(), FIXTURE_ME)).toBe('review');
  });

  it('offers nothing while the PR is red or conflicts, unless the failure is not its doing', () => {
    const red = pushed({ checks: { total: 6, fail: 1 } });
    expect(workbenchPrimaryAction(red, FIXTURE_ME)).toBeNull();
    expect(workbenchPrimaryAction(red, FIXTURE_ME, [], { failureNotCaused: true })).toBe('review');
    expect(workbenchPrimaryAction(pushed({ mergeable: false }), FIXTURE_ME)).toBeNull();
  });
});
