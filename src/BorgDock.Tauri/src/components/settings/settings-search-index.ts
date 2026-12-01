// src/components/settings/settings-search-index.ts
import type { SettingsSectionId } from './sections-catalog';

export interface FieldEntry {
  sectionId: SettingsSectionId;
  anchorId: string;
  label: string;
  hint?: string;
  keywords?: ReadonlyArray<string>;
}

export const SETTINGS_FIELDS: ReadonlyArray<FieldEntry> = [
  {
    sectionId: 'notes',
    anchorId: 'notes-folder',
    label: 'Vault',
    keywords: ['notes', 'folder', 'sync', 'onedrive', 'syncthing', 'share', 'machines', 'obsidian'],
  },
  {
    sectionId: 'notes',
    anchorId: 'daily-note-folder',
    label: 'Daily note folder',
    keywords: ['today', 'obsidian', 'location'],
  },

  // GitHub
  {
    sectionId: 'github',
    anchorId: 'auth-method',
    label: 'Auth method',
    keywords: ['gh', 'cli', 'pat', 'token'],
  },
  { sectionId: 'github', anchorId: 'username', label: 'Username' },
  {
    sectionId: 'github',
    anchorId: 'poll-interval',
    label: 'Poll interval',
    keywords: ['frequency', 'refresh'],
  },
  { sectionId: 'github', anchorId: 'rate-limit', label: 'Rate limit', keywords: ['quota'] },
  {
    sectionId: 'github',
    anchorId: 'ci-daily-limit',
    label: 'Related CI failures',
    keywords: ['ci', 'failures', 'evidence', 'grouping', 'flaky', 'checks'],
  },
  {
    sectionId: 'github',
    anchorId: 'ci-log-tail',
    label: 'CI log tail',
    keywords: ['logs', 'size'],
  },
  {
    sectionId: 'github',
    anchorId: 'ci-retention',
    label: 'CI failure history',
    keywords: ['retention'],
  },
  {
    sectionId: 'github',
    anchorId: 'ci-lease',
    label: 'Investigation owner check-in',
    keywords: ['claim', 'lease'],
  },

  // Repositories
  { sectionId: 'repos', anchorId: 'tracked-repositories', label: 'Tracked repositories' },
  {
    sectionId: 'repos',
    anchorId: 'remote-worktrees',
    label: 'Remote worktrees',
    keywords: ['ssh', 'mac', 'remote repository'],
  },
  { sectionId: 'repos', anchorId: 'local-folder', label: 'Local folder' },
  {
    sectionId: 'repos',
    anchorId: 'scan-folder',
    label: 'Scan parent folder',
    keywords: ['discover'],
  },

  // Azure DevOps
  { sectionId: 'ado', anchorId: 'organization', label: 'Organization' },
  { sectionId: 'ado', anchorId: 'project', label: 'Project' },
  {
    sectionId: 'ado',
    anchorId: 'auth-method',
    label: 'Auth method',
    keywords: ['az', 'cli', 'pat'],
  },
  { sectionId: 'ado', anchorId: 'poll-interval', label: 'Poll interval' },
  {
    sectionId: 'ado',
    anchorId: 'match-by',
    label: 'Match by',
    keywords: ['link', 'work item', 'wi'],
  },

  // SQL
  { sectionId: 'sql', anchorId: 'connections', label: 'Connections' },
  { sectionId: 'sql', anchorId: 'default-connection', label: 'Default connection' },
  { sectionId: 'sql', anchorId: 'read-only-default', label: 'Read-only by default' },
  {
    sectionId: 'sql',
    anchorId: 'confirm-destructive',
    label: 'Confirm DELETE / UPDATE without WHERE',
  },

  // Appearance
  { sectionId: 'appearance', anchorId: 'theme', label: 'Theme' },
  { sectionId: 'appearance', anchorId: 'pr-density', label: 'Pull request density' },
  {
    sectionId: 'appearance',
    anchorId: 'stale-after-days',
    label: 'Stale after',
    keywords: ['stale'],
  },
  {
    sectionId: 'appearance',
    anchorId: 'reduce-motion',
    label: 'Reduce motion',
    keywords: ['animation', 'transition'],
  },
  { sectionId: 'appearance', anchorId: 'sidebar-edge', label: 'Sidebar edge' },
  { sectionId: 'appearance', anchorId: 'sidebar-mode', label: 'Sidebar mode' },
  { sectionId: 'appearance', anchorId: 'sidebar-width', label: 'Sidebar width' },
  {
    sectionId: 'appearance',
    anchorId: 'global-hotkey',
    label: 'Global hotkey',
    keywords: ['shortcut'],
  },
  { sectionId: 'appearance', anchorId: 'flyout-hotkey', label: 'Flyout hotkey' },
  { sectionId: 'appearance', anchorId: 'quick-review-hotkey', label: 'Quick review hotkey' },
  {
    sectionId: 'appearance',
    anchorId: 'quick-review-require-all-files',
    label: 'Require file review before approving',
    keywords: ['quick review', 'approve', 'all files'],
  },
  { sectionId: 'appearance', anchorId: 'wt-profile', label: 'Windows Terminal profile' },
  { sectionId: 'appearance', anchorId: 'run-at-startup', label: 'Run at startup' },
  { sectionId: 'appearance', anchorId: 'start-minimized', label: 'Start minimized to tray' },
  { sectionId: 'appearance', anchorId: 'restore-last-selection', label: 'Restore last selection' },

  // Notifications
  {
    sectionId: 'notif',
    anchorId: 'activity-categories',
    label: 'What pops up',
    keywords: ['popup', 'activity', 'checks', 'reviews', 'merge', 'deploy', 'agents', 'ci'],
  },
  {
    sectionId: 'notif',
    anchorId: 'seen-in-t3',
    label: "A visit in T3 marks a thread's updates read",
  },
  {
    sectionId: 'notif',
    anchorId: 'read-on-open',
    label: 'Opening something marks its updates read',
  },
  { sectionId: 'notif', anchorId: 'taskbar-badge', label: 'Count on the taskbar icon' },
  {
    sectionId: 'notif',
    anchorId: 'phone-push',
    label: 'Push to my phone',
    keywords: ['home assistant', 'webhook', 'mobile', 'iphone'],
  },
  { sectionId: 'notif', anchorId: 'phone-webhook', label: 'Webhook address' },
  {
    sectionId: 'notif',
    anchorId: 'phone-link',
    label: 'BorgDock for iPhone',
    keywords: ['iphone', 'link', 'qr', 'mobile', 'app'],
  },
  { sectionId: 'notif', anchorId: 'phone-link-desk', label: "Share when I'm at my desk" },
  { sectionId: 'notif', anchorId: 'phone-link-reads', label: "Share what I've read" },
  { sectionId: 'notif', anchorId: 'sounds', label: 'Sounds' },
  { sectionId: 'notif', anchorId: 'sound-on-merge', label: 'Play sound on merge' },
  { sectionId: 'notif', anchorId: 'nudge-pending', label: 'Nudge for pending reviews' },
  { sectionId: 'notif', anchorId: 'remind-every', label: 'Remind every' },
  { sectionId: 'notif', anchorId: 'escalate', label: 'Escalate urgency over time' },

  // AI accounts
  {
    sectionId: 'accounts',
    anchorId: 'ai-accounts',
    label: 'AI account labels',
    keywords: ['claude', 'codex', 'usage', 'limits', 'rail', 'label', 'colour', 'color'],
  },
  {
    sectionId: 'accounts',
    anchorId: 'ai-show-github',
    label: 'Show GitHub API with the limits',
    keywords: ['rate limit', 'requests', 'rail'],
  },
  {
    sectionId: 'accounts',
    anchorId: 'ai-keep-order',
    label: 'Keep my order in the rail',
    keywords: ['accounts', 'sort', 'least left'],
  },
  {
    sectionId: 'accounts',
    anchorId: 'ai-warn-under',
    label: 'Warn under this percentage left',
    keywords: ['usage', 'limit', 'red', 'threshold'],
  },

  // Agents and headless summaries
  {
    sectionId: 'agents',
    anchorId: 'default-agent-provider',
    label: 'Default agent provider',
    keywords: ['t3', 'claude', 'codex'],
  },
  {
    sectionId: 'agents',
    anchorId: 't3-pairing',
    label: 'T3 pairing',
    keywords: ['t3', 'pair', 'token', 'dispatch'],
  },
  {
    sectionId: 'agents',
    anchorId: 't3-hosts',
    label: 'T3 on other machines',
    keywords: ['dispatch', 'remote', 'host', 'pair'],
  },
  {
    sectionId: 'agents',
    anchorId: 'dispatch-prompt-pickup',
    label: 'Dispatch prompts',
    keywords: ['t3', 'launch', 'pick up', 'qa'],
  },
  {
    sectionId: 'agents',
    anchorId: 'summary-effort',
    label: 'Summary and review guide effort',
    keywords: ['quick review', 'guide', 'reasoning', 'thinking', 'claude', 'codex'],
  },
  {
    sectionId: 'agents',
    anchorId: 'summary-fast',
    label: 'Codex fast mode',
    keywords: ['quick review', 'guide', 'summaries', 'speed', 'service tier'],
  },
  {
    sectionId: 'agents',
    anchorId: 'guide-instructions',
    label: 'Review guide instructions',
    keywords: ['quick review', 'guide', 'prompt', 'custom'],
  },
  {
    sectionId: 'agents',
    anchorId: 'guide-skip',
    label: 'Files the review guide skips',
    keywords: ['quick review', 'guide', 'ignore', 'exclude', 'html', 'plans', 'tokens'],
  },
  {
    sectionId: 'agents',
    anchorId: 'comment-agent-accounts',
    label: 'Agent accounts',
    hint: 'Comment authors in Quick Review',
    keywords: ['quick review', 'comments', 'vera', 'bot', 'humans', 'filter', 'github'],
  },
  {
    sectionId: 'agents',
    anchorId: 'comment-bot-accounts',
    label: 'Also count as bots',
    hint: 'Comment authors in Quick Review',
    keywords: ['quick review', 'comments', 'coderabbit', 'claude', 'filter', 'github'],
  },
  {
    sectionId: 'agents',
    anchorId: 'review-guide-auto',
    label: 'Write review guides automatically',
    keywords: ['quick review', 'guide', 'summaries', 'claude', 'codex'],
  },
  {
    sectionId: 'agents',
    anchorId: 'review-guide-background',
    label: 'Write review guides ahead',
    keywords: ['quick review', 'guide', 'background', 'ahead', 'prepare', 'summaries'],
  },
  {
    sectionId: 'agents',
    anchorId: 'risk-assessment-auto',
    label: 'Assess regression risk automatically',
    keywords: ['quick review', 'risk', 'regression', 'break', 'summaries', 'claude', 'codex'],
  },

  // Updates
  { sectionId: 'updates', anchorId: 'auto-check', label: 'Auto-check for updates' },
  { sectionId: 'updates', anchorId: 'auto-download', label: 'Auto-download updates' },
  { sectionId: 'updates', anchorId: 'check-now', label: 'Check now' },
  { sectionId: 'updates', anchorId: 'recent-releases', label: 'Recent releases' },

  // Maintenance
  { sectionId: 'maintenance', anchorId: 'prune-worktrees', label: 'Prune worktrees' },
  { sectionId: 'maintenance', anchorId: 'reset-onboarding', label: 'Reset onboarding' },
  { sectionId: 'maintenance', anchorId: 'clear-cache', label: 'Clear cache' },
  { sectionId: 'maintenance', anchorId: 'reset-everything', label: 'Reset all settings' },
  { sectionId: 'maintenance', anchorId: 'diagnostics', label: 'Diagnostics' },
];
