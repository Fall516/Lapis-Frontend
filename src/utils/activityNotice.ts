import type { RoleActivityProgress } from '../stores/activityStore';

export function latestActivityNotice(activities: RoleActivityProgress[]): RoleActivityProgress | undefined {
  // Stop receipts and archived copies describe another task; they are not a new activity.
  const latest = activities.filter(row => !row.id.includes(':history:') && row.kind !== 'garden-stop')
    .sort((a, b) => b.startedAt - a.startedAt || b.updatedAt - a.updatedAt)[0];
  // A finished latest task cannot uncover an older task behind it.
  return latest && ['queued', 'running', 'waiting'].includes(latest.state) ? latest : undefined;
}

export function activityNoticeIdentity(activity: RoleActivityProgress): string {
  return JSON.stringify([activity.aiId, activity.id, activity.startedAt]);
}
