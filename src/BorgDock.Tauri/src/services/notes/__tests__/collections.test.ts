import { describe, expect, it } from 'vitest';
import { readCanvas, withoutCard } from '../canvas';
import { parseNote } from '../parse';
import { changeProperty, defaultQuery, queryNotes } from '../properties';

describe('property views', () => {
  it('adds properties without touching the body and updates just the selected field', () => {
    expect(changeProperty('# Plan\n', 'status', 'Open')).toBe('---\nstatus: Open\n---\n# Plan\n');
    const text =
      '---\n# keep this\nstatus: Old\nowner:\n  team: Docs\ntags: [one, two]\n---\n# Plan\n';
    const next = changeProperty(text, 'status', 'Open');
    expect(next).toContain('# keep this');
    expect(next).toContain('team: Docs');
    expect(next).toMatch(/---\n# Plan\n$/);
    expect(() => changeProperty(text, 'owner', 'Other')).toThrow('structured');
    expect(() => changeProperty('---\nstatus: open', 'status', 'Done')).toThrow('Close');
    expect(changeProperty(changeProperty(text, 'tags', 'two, three'), 'status', '')).not.toContain(
      'status:',
    );
  });
  it('combines filters, including list values, then sorts', () => {
    const notes = ['Open', 'Closed', 'Open'].map((status, i) =>
      parseNote(
        `Note ${i}.md`,
        changeProperty(changeProperty('', 'status', status), 'tags', 'a,b'),
      ),
    );
    const result = queryNotes(notes, {
      ...defaultQuery,
      filters: [
        { id: '1', key: 'tags', value: 'b' },
        { id: '2', key: 'status', value: 'OPEN' },
      ],
      descending: true,
    });
    expect(result.map((note) => note.title)).toEqual(['Note 2', 'Note 0']);
  });
});

describe('canvas files', () => {
  it('preserves extension fields and removes connections when a card is removed', () => {
    const node = {
      type: 'text',
      x: 0,
      y: 0,
      width: 200,
      height: 120,
      text: 'What next?',
      color: '3',
    };
    const board = readCanvas(
      JSON.stringify({
        custom: 'keep',
        nodes: [
          { ...node, id: 'a' },
          { ...node, id: 'b' },
        ],
        edges: [{ id: 'ab', fromNode: 'a', toNode: 'b' }],
      }),
    );
    expect(withoutCard(board, 'a')).toMatchObject({
      custom: 'keep',
      edges: [],
      nodes: [{ id: 'b', color: '3' }],
    });
    expect(readCanvas('{}')).toEqual({ nodes: [], edges: [] });
    expect(() => readCanvas('{"nodes":[42]}')).toThrow('Invalid');
  });
});
