import { describe, expect, it } from 'vitest';
import { anchorRange, embeddedText } from '../note-anchor';
import { parseNote } from '../parse';
import { unlinkedMentions } from '../unlinked-mentions';

describe('linked note excerpts', () => {
  const text =
    '---\naliases: [Beacon]\n---\n# Project\n\n## Scope\nFirst line\nsecond line ^scope\n\n### Details\nLeaf\n\n## Later\nSkip this.';
  it('includes child sections and only the named paragraph for a block', () => {
    expect(embeddedText(text, 'Scope')).toBe(
      '## Scope\nFirst line\nsecond line ^scope\n\n### Details\nLeaf',
    );
    expect(embeddedText(text, '^scope')).toBe('First line\nsecond line');
    expect(embeddedText(text)).toMatch(/^# Project/);
    expect(anchorRange(text, '^scope')?.start).toBe(6);
    expect(anchorRange(text, 'Missing')).toBeUndefined();
  });
  it('embeds a whole list for a standalone block ID and a single item for an inline ID', () => {
    expect(embeddedText('Intro\n- first\n  continued\n- second\n\n^items', '^items')).toBe(
      '- first\n  continued\n- second',
    );
    expect(embeddedText('- first\n+ second\n\n^items', '^items')).toBe('+ second');
    expect(embeddedText('- first\n- second ^item', '^item')).toBe('- second');
  });
  it('offers only plain-text occurrences, including aliases, with source offsets', () => {
    const source =
      '---\nproject: Beacon\n---\nProject met BEACON. Projector was busy. [[Project]] and ![[Project#Detail|Beacon]]\n`Project` [Beacon](https://example.com/Project)\n```\nProject\n```\n<!-- Beacon -->\n#Beacon and ^Project';
    const matches = unlinkedMentions(source, parseNote('Project.md', text));
    expect(matches.map((match) => source.slice(match.from, match.to))).toEqual([
      'Project',
      'BEACON',
    ]);
  });
});
