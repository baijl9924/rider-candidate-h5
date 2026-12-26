import React, { useState } from 'react';
import { CONSENT_VERSION, SUPPORT_HOTLINE } from '../api/types';
import { useSession } from '../state/sessionStore';

const CITIES = [
  { id: 'beijing', label: '北京' },
  { id: 'shanghai', label: '上海' },
  { id: 'shenzhen', label: '深圳' },
];

export const ConsentPage: React.FC = () => {
  const {
    sourceChannel,
    cityId,
    setCityId,
    startSessionWithConsent,
    isSending,
    platform,
    deletionReceipt,
    clearDeletionReceipt,
  } = useSession();

  const [agreed, setAgreed] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [validationHint, setValidationHint] = useState<string | null>(null);

  const handleStart = async () => {
    if (!agreed) {
      setValidationHint('请先勾选下方同意框，确认已阅读告知内容后再开始报名。');
      return;
    }
    setValidationHint(null);
    setDeclined(false);
    await startSessionWithConsent({ cityId, sourceChannel });
  };

  return (
    <main className="page-container" data-testid="consent-page">
      {deletionReceipt && (
        <section className="alert-card alert-card--success" role="status" data-testid="deletion-receipt-banner">
          <div className="alert-card__head">
            <strong>授权已撤回 · 数据已销毁</strong>
            <button type="button" className="link-btn" onClick={clearDeletionReceipt}>
              关闭提示
            </button>
          </div>
          <p>{deletionReceipt.message || '您的个人档案与本地缓存已清空。'}</p>
          {deletionReceipt.receipt_id && (
            <p className="mono-note">删除回执号：{deletionReceipt.receipt_id}</p>
          )}
        </section>
      )}

      <section className="hero-card">
        <div className="hero-card__eyebrow">
          <span className="channel-badge" data-testid="source-channel-badge">
            渠道入口：{sourceChannel}
          </span>
          <span className="version-badge" data-testid="consent-version-badge">
            告知书 {CONSENT_VERSION}
          </span>
        </div>
        <h1 className="hero-card__title">骑手报名 · 个人信息收集告知与同意</h1>
        <p className="hero-card__subtitle">
          几分钟对话完成 7 项基础报名、问清公开政策、预约就近站点面试。最终录用与淘汰始终由人工确认。
        </p>

        <div className="city-picker" role="group" aria-label="选择意向工作城市">
          <span className="city-picker__label">意向城市：</span>
          <div className="city-picker__options">
            {CITIES.map((city) => (
              <button
                key={city.id}
                type="button"
                className={`chip-btn ${cityId === city.id ? 'chip-btn--active' : ''}`}
                aria-pressed={cityId === city.id}
                onClick={() => setCityId(city.id)}
                data-testid={`city-btn-${city.id}`}
              >
                {city.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="disclosure-card" aria-label="个人信息处理告知要点">
        <div className="disclosure-grid">
          <article className="disclosure-item">
            <h2 className="disclosure-item__title">1. 我们收集什么（最小必要 7 项）</h2>
            <p>
              仅收集称呼、出生年月（核验年满 18 周岁）、意向区域（街道级）、全/兼职意向、电动车情况、到岗时间、配送经验；若您主动提供联系方式，将立即加密脱敏保存，送入大模型前自动隐藏。
            </p>
          </article>

          <article className="disclosure-item disclosure-item--highlight">
            <h2 className="disclosure-item__title">2. 我们明确不收集什么</h2>
            <p>
              线上对话阶段<strong>不收集身份证号、身份证照片、银行卡号、人脸或指纹等生物识别信息</strong>，不收取任何报名费。
            </p>
          </article>

          <article className="disclosure-item">
            <h2 className="disclosure-item__title">3. 信息用途与保存期限</h2>
            <p>
              仅用于招聘初筛、公开政策答疑与就近站点面试预约。未录用档案最长保留 <strong>90 天</strong>、对话记录保留 <strong>30 天</strong>；未满 18 周岁将礼貌终止并在 <strong>24 小时内</strong>自动清除。
            </p>
          </article>

          <article className="disclosure-item">
            <h2 className="disclosure-item__title">4. 您的个人信息权利</h2>
            <p>
              您可随时在顶部「隐私自助」中心查看、更正、下载个人数据副本、撤回授权并立即删除全部记录，或随时转接人工专员。
            </p>
          </article>
        </div>
      </section>

      <section className="consent-action-card">
        <label className="consent-checkbox-label" data-testid="consent-checkbox-label">
          <input
            type="checkbox"
            className="consent-checkbox"
            checked={agreed}
            onChange={(e) => {
              setAgreed(e.target.checked);
              if (e.target.checked) {
                setValidationHint(null);
                setDeclined(false);
              }
            }}
            data-testid="consent-checkbox"
          />
          <span>
            我已阅读并同意上述《个人信息收集告知书》（版本 <strong>{CONSENT_VERSION}</strong>），同意开始 AI 招聘对话。
          </span>
        </label>

        {validationHint && (
          <p className="inline-error" role="alert" data-testid="consent-validation-hint">
            {validationHint}
          </p>
        )}

        <div className="consent-buttons">
          <button
            type="button"
            className="btn btn--primary btn--block"
            disabled={!agreed || isSending}
            onClick={handleStart}
            data-testid="start-apply-btn"
          >
            {isSending ? '正在建立加密会话…' : '同意并开始 AI 报名'}
          </button>

          <button
            type="button"
            className="btn btn--secondary btn--block"
            onClick={() => setDeclined((v) => !v)}
            data-testid="decline-consent-btn"
          >
            不同意 · 改用电话咨询
          </button>
        </div>

        {declined && (
          <div className="decline-panel" role="region" aria-label="电话咨询出口" data-testid="decline-hotline-panel">
            <h3>尊重您的选择 — 未收集任何个人信息</h3>
            <p>
              您可以不通过线上 AI 对话，直接拨打人工招聘咨询专线了解岗位信息与附近站点地址（每日 09:00–21:00）：
            </p>
            <div className="decline-panel__actions">
              <a
                href={`tel:${SUPPORT_HOTLINE}`}
                className="btn btn--primary"
                onClick={() => platform.makePhoneCall(SUPPORT_HOTLINE)}
                data-testid="decline-call-link"
              >
                拨打咨询专线 {SUPPORT_HOTLINE}
              </a>
              <button type="button" className="btn btn--ghost" onClick={() => setDeclined(false)}>
                返回重新考虑
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
};
