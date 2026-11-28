import { markdownLanguage } from '@codemirror/lang-markdown';
import { commands } from '@/generated/commands';
import { commandData } from '@/services/native-command';

const prefix = 'Attachments/';

function parentPrefix(note: string) {
  return '../'.repeat(note.split('/').length - 1);
}

export function resolveAttachment(note: string, url: string) {
  const up = parentPrefix(note);
  const path = url.startsWith(up) ? url.slice(up.length) : '';
  return attachmentId(path) ? path : null;
}

export function rebaseAttachments(text: string, source: string, target: string) {
  if (parentPrefix(source) === parentPrefix(target) || !text.includes(prefix)) return text;
  const edits: { from: number; to: number; url: string }[] = [];
  markdownLanguage.parser.parse(text).iterate({
    enter(node) {
      if (node.name !== 'URL') return;
      const path = resolveAttachment(source, text.slice(node.from, node.to));
      if (path) edits.push({ from: node.from, to: node.to, url: parentPrefix(target) + path });
    },
  });
  for (const { from, to, url } of edits.reverse())
    text = text.slice(0, from) + url + text.slice(to);
  return text;
}

export function attachmentId(url: string) {
  if (!url.startsWith(prefix)) return null;
  const id = url.slice(prefix.length);
  return /^[a-f0-9-]{36}-[\w.-]*$/i.test(id) ? id : null;
}

export async function saveAttachment(folder: string | null, file: File) {
  if (file.size > 32 * 1024 * 1024) throw new Error('Attachments must fit within 32 MB.');
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(file);
  });
  let name = file.name || 'Attachment';
  const imageType = /^image\/(png|jpeg|gif|webp)$/.exec(file.type)?.[1];
  if (imageType && !/\.(png|jpe?g|gif|webp)$/i.test(name)) name += `.${imageType}`;
  const extension = /\.[a-z0-9]{1,16}$/i.exec(name)?.[0] ?? '';
  if (name.length > 120) name = name.slice(0, 120 - extension.length) + extension;
  const id = await commandData(commands.notesSaveAttachment(folder, name, data));
  return prefix + id;
}

export function attachmentMarkdown(note: string, path: string, name: string) {
  const image = /\.(png|jpe?g|gif|webp)$/i.test(path);
  const label = name.replace(/[[\]\\\r\n]/g, ' ');
  return `${image ? '!' : ''}[${label}](${parentPrefix(note)}${path})`;
}

export async function readAttachmentImage(folder: string | null, path: string) {
  const id = attachmentId(path);
  if (!id) throw new Error('Invalid image path.');
  return commandData(commands.notesReadImage(folder, id));
}
