import type { CanvasDocument } from '@/services/notes/canvas';
import { memoryNotesStorage } from '@/services/notes/storage';
import { getControl } from '../../../../.storybook/mocks/control';

const notes = [
  [
    'CSV export drops the last column',
    'Exports',
    'Investigation',
    'In review',
    'An empty final cell disappears when the writer skips the last delimiter.',
  ],
  [
    'Excel export',
    'Exports',
    'Design',
    'Draft',
    'The spreadsheet and CSV exporters share one writer.',
  ],
  [
    'March invoice samples',
    'Exports',
    'Dataset',
    'Ready',
    'Three invoices have an empty final cell.',
  ],
  [
    'QA checklist',
    'Exports',
    'Test plan',
    'Ready',
    'Export the March invoices as CSV and Excel. Check the column count in both files.',
  ],
  [
    'Report writer decision',
    'Exports',
    'Decision',
    'Accepted',
    'Keep empty cells in the shared writer.',
  ],
  [
    'Rollout notes',
    'Exports',
    'Release',
    'Draft',
    'Ship the writer after both regression tests pass.',
  ],
  [
    'Technician availability',
    'Scheduling',
    'Design',
    'Draft',
    'Show absences on the planning board.',
  ],
];

export const collectionNotes = Object.fromEntries(
  notes.map(([title, project, type, status, body]) => [
    `Projects/${title}.md`,
    `---\nproject: ${project}\ntype: ${type}\nstatus: ${status}\n---\n# ${title}\n\n${body}\n`,
  ]),
);

const board: CanvasDocument = {
  nodes: [
    { id: 'bug', type: 'text', text: 'AB#60102', x: 32, y: 36, width: 180, height: 84 },
    {
      id: 'investigation',
      type: 'file',
      file: 'Projects/CSV export drops the last column.md',
      x: 274,
      y: 86,
      width: 245,
      height: 144,
    },
    { id: 'pr', type: 'text', text: 'acme/shop#3712', x: 586, y: 24, width: 210, height: 84 },
    {
      id: 'qa',
      type: 'file',
      file: 'Projects/QA checklist.md',
      x: 586,
      y: 183,
      width: 240,
      height: 135,
    },
  ],
  edges: [
    { id: 'reported', fromNode: 'bug', toNode: 'investigation' },
    { id: 'fix', fromNode: 'investigation', toNode: 'pr' },
    { id: 'test', fromNode: 'investigation', toNode: 'qa' },
  ],
};

export function seedCanvas() {
  const storage = memoryNotesStorage({ 'Export investigation.canvas': JSON.stringify(board) });
  const commands = getControl().invokeResponses;
  commands.notes_list = async () => ({
    canvases: (await storage.list(null)).notes,
    notes: [],
    folders: [],
  });
  commands.notes_read_many = async ({ paths }: { paths: string[] }) =>
    [...(await storage.readMany(null, paths))].map(([path, contents]) => ({ path, contents }));
  commands.notes_write = ({
    path,
    contents,
    base,
  }: {
    path: string;
    contents: string;
    base: string | null;
  }) => storage.write(null, path, contents, base);
}
