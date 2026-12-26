import React, { useState } from 'react';
import { SLOT_LABELS, SLOT_ORDER, type AgentProgress } from '../api/types';

interface ProgressStripProps {
  progress: AgentProgress;
  sourceChannel: string;
}

export const ProgressStrip: React.FC<ProgressStripProps> = ({ progress, sourceChannel }) => {
  const [expanded, setExpanded] = useState(false);
  const done = Math.min(progress.done, progress.total);
  const pct = Math.round((done / Math.max(progress.total, 1)) * 100);
  const filledSet = new Set(progress.fields);

  return (
    <section className="progress-card" aria-label="报名信息收集进度" data-testid="progress-strip">
      <div className="progress-card__top">
        <div className="progress-card__title-group">
          <span className="progress-card__label">报名进度</span>
          <strong className="progress-card__count" data-testid="progress-count">
            {done}/{progress.total}
          </strong>
          <span className="progress-card__channel">渠道：{sourceChannel}</span>
        </div>
        <button
          type="button"
          className="link-btn"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          data-testid="progress-toggle-btn"
        >
          {expanded ? '收起明细' : '查看 7 项'}
        </button>
      </div>

      <div
        className="progress-bar"
        role="progressbar"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-label={`已完成 ${done} 项，共 ${progress.total} 项`}
      >
        <div className="progress-bar__fill" style={{ width: `${pct}%` }} />
      </div>

      <div className={`slot-chips ${expanded ? 'slot-chips--expanded' : ''}`}>
        {SLOT_ORDER.map((slot) => {
          const ok = filledSet.has(slot);
          if (!expanded && !ok) return null;
          return (
            <span
              key={slot}
              className={`slot-chip ${ok ? 'slot-chip--done' : 'slot-chip--todo'}`}
              data-testid={`slot-chip-${slot}`}
            >
              <span aria-hidden="true">{ok ? '✓' : '○'}</span> {SLOT_LABELS[slot]}
            </span>
          );
        })}
        {!expanded && done === 0 && (
          <span className="slot-chip slot-chip--hint">待收集：称呼、出生年月、意向区域等 7 项</span>
        )}
      </div>
    </section>
  );
};
