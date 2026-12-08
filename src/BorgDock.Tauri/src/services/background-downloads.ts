import { commands } from '@/generated/commands';
import { createLogger } from '@/services/logger';

const log = createLogger('network-cost');
let pending: Promise<boolean> | undefined;

/** Multiple consumers starting together can share one read of the OS connection cost. */
export function backgroundDownloadsAllowed(): Promise<boolean> {
  pending ??= readNetworkCost().finally(() => {
    pending = undefined;
  });
  return pending;
}

async function readNetworkCost(): Promise<boolean> {
  try {
    return (await commands.backgroundDownloadsAllowed()) !== false;
  } catch (error) {
    log.debug('Could not read the connection cost', { error: String(error) });
    return true;
  }
}
