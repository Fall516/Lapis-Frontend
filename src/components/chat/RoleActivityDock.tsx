import { Activity, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { RoleActivityProgress } from '../../stores/activityStore';
import { RoleActivityTimelineCard } from './RoleActivityProgress';
import { activityNoticeIdentity, latestActivityNotice } from '../../utils/activityNotice';

export function RoleActivityDock({ activities }: { activities: RoleActivityProgress[] }) {
  const [expanded, setExpanded] = useState(false);
  const [expandedTask, setExpandedTask] = useState('');
  const latest = latestActivityNotice(activities);
  const identity = latest ? activityNoticeIdentity(latest) : '';
  const visible = !!latest;
  const isExpanded = expanded && expandedTask === identity;
  if (!visible || !latest) return null;
  return (
    <section className="role-activity-dock pointer-events-auto" aria-label="角色活动" data-activity-dock>
      <div className="role-activity-dock-surface" data-activity-dock-glass aria-hidden="true" />
      <button type="button" className="role-activity-dock-toggle" aria-expanded={isExpanded}
        onClick={() => { setExpandedTask(identity); setExpanded(!isExpanded); }}>
        <Activity size={14} aria-hidden="true" className="shrink-0" />
        <span className="shrink-0">{latest.title}</span>
        <span className="role-activity-dock-summary">{latest.stage}</span>
        <ChevronDown size={14} aria-hidden="true" className={`shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
      </button>
      {isExpanded && <div className="role-activity-dock-list">
        <RoleActivityTimelineCard key={identity} activity={latest} dock detailsOpen />
      </div>}
    </section>
  );
}
