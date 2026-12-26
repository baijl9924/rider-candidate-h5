import React from 'react';
import type { PolicyCitation } from '../api/types';

interface PolicyCardProps {
  citations: PolicyCitation[];
}

const DEFAULT_DISCLAIMER =
  '以上政策摘自公开招聘说明文档，仅供参考，不构成收入或录用承诺，最终以签约协议及站点实际规定为准。';

export const PolicyCard: React.FC<PolicyCardProps> = ({ citations }) => {
  if (!citations || citations.length === 0) return null;
  const disclaimer = citations[0]?.disclaimer || DEFAULT_DISCLAIMER;

  return (
    <aside className="policy-card" aria-label="政策出处与免责声明" data-testid="policy-card">
      <div className="policy-card__header">
        <span className="policy-card__badge">政策出处溯源</span>
      </div>
      <ul className="policy-card__list">
        {citations.map((cite, index) => (
          <li key={`${cite.doc_name}-${cite.version}-${index}`} className="policy-card__item">
            <span className="policy-card__doc">
              《{cite.doc_name}》
              <strong className="policy-card__ver">{cite.version}</strong>
            </span>
            <span className="policy-card__sec">{cite.section}</span>
          </li>
        ))}
      </ul>
      <p className="policy-card__disclaimer" data-testid="policy-disclaimer">
        免责声明：{disclaimer}
      </p>
    </aside>
  );
};
