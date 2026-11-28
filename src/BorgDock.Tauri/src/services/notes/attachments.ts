import { commands } from '@/generated/commands';
import { commandData } from '@/services/native-command';

const prefix = '.attachments/';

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
  const id = await commandData(commands.notesSaveAttachment(folder, name, data));
  return prefix + id;
}

export function attachmentMarkdown(path: string, name: string) {
  const image = /\.(png|jpe?g|gif|webp)$/i.test(path);
  const label = name.replace(/[[\]\\\r\n]/g, ' ');
  return `${image ? '!' : ''}[${label}](${path})`;
}

export async function readAttachmentImage(folder: string | null, path: string) {
  const id = attachmentId(path);
  if (!id) throw new Error('Invalid image path.');
  return commandData(commands.notesReadImage(folder, id));
}
