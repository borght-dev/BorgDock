import { describe, expect, it } from 'vitest';
import { attachmentMarkdown, rebaseAttachments, resolveAttachment } from '../attachments';

const file = 'Attachments/123e4567-e89b-12d3-a456-426614174000-report.pdf';
describe('vault attachment paths', () => {
  it('writes ordinary Markdown relative to the containing note', () => {
    const link = attachmentMarkdown('Work/Pumps/Plan.md', file, 'Report.pdf');
    expect(link).toBe(`[Report.pdf](../../${file})`);
    expect(resolveAttachment('Work/Pumps/Plan.md', `../../${file}`)).toBe(file);
    expect(resolveAttachment('Work/Pumps/Plan.md', `../../../${file}`)).toBeNull();
    expect(resolveAttachment('Plan.md', `${file}/../other.pdf`)).toBeNull();
  });

  it('rebases real Markdown links when moving notes or passages, leaving code alone', () => {
    const link = `[Report](../${file})`;
    const source = `${link}\n\n\`${link}\``;
    expect(rebaseAttachments(source, 'Work/Plan.md', 'Archive/Pumps/Plan.md')).toBe(
      `[Report](../../${file})\n\n\`${link}\``,
    );
  });
});
