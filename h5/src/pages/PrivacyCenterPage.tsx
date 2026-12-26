import React, { useEffect, useState } from 'react';
import { contractApi } from '../api/client';
import {
  SUPPORT_HOTLINE,
  type CandidateContractDTO,
  type ConsentRecordItem,
  type HealthCertStatus,
  type JobType,
} from '../api/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useSession } from '../state/sessionStore';

const JOB_TYPE_LABEL: Record<JobType, string> = {
  fulltime: '全职骑手',
  parttime: '兼职众包',
  undecided: '暂未确定',
};

const HEALTH_CERT_LABEL: Record<HealthCertStatus, string> = {
  holding: '已持有有效健康证',
  processing: '办理中',
  none: '暂未办理',
  unknown: '未填写',
};

export const PrivacyCenterPage: React.FC = () => {
  const {
    session,
    platform,
    navigate,
    updateCandidateLocal,
    withdrawConsentAndPurge,
    triggerHandoff,
    isSending,
  } = useSession();

  const [viewedProfile, setViewedProfile] = useState<CandidateContractDTO | null>(session?.candidate ?? null);
  const [consents, setConsents] = useState<ConsentRecordItem[]>([]);
  const [loadingView, setLoadingView] = useState(false);
  const [activeTab, setActiveTab] = useState<'view' | 'rectify' | 'export'>('view');
  const [notice, setNotice] = useState<string | null>(null);
  const [exportPreview, setExportPreview] = useState<string | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);

  // Rectify form state
  const [areaText, setAreaText] = useState(session?.candidate?.area_text ?? '');
  const [jobType, setJobType] = useState<JobType>(session?.candidate?.job_type ?? 'undecided');
  const [hasEbike, setHasEbike] = useState<string>(
    session?.candidate?.has_ebike === true ? 'yes' : session?.candidate?.has_ebike === false ? 'no' : 'unknown',
  );
  const [startText, setStartText] = useState(session?.candidate?.start_text ?? '');
  const [experienceText, setExperienceText] = useState(session?.candidate?.experience_text ?? '');
  const [healthCert, setHealthCert] = useState<HealthCertStatus>(session?.candidate?.health_cert ?? 'unknown');

  const syncForm = (cand: CandidateContractDTO) => {
    setAreaText(cand.area_text ?? '');
    setJobType(cand.job_type ?? 'undecided');
    setHasEbike(cand.has_ebike === true ? 'yes' : cand.has_ebike === false ? 'no' : 'unknown');
    setStartText(cand.start_text ?? '');
    setExperienceText(cand.experience_text ?? '');
    setHealthCert(cand.health_cert ?? 'unknown');
  };

  const loadMyData = async () => {
    if (!session) return;
    setLoadingView(true);
    setNotice(null);
    try {
      const dsar = await contractApi.executeDsar(session.candidateId, 'view', session.sessionToken);
      const res = dsar.result as { candidate?: CandidateContractDTO; consents?: ConsentRecordItem[] } | null;
      if (res?.candidate) {
        setViewedProfile(res.candidate);
        updateCandidateLocal(res.candidate);
        syncForm(res.candidate);
      }
      if (Array.isArray(res?.consents)) {
        setConsents(res.consents);
      }
    } catch {
      if (session.candidate) {
        setViewedProfile(session.candidate);
        syncForm(session.candidate);
      }
    } finally {
      setLoadingView(false);
    }
  };

  useEffect(() => {
    if (session) {
      void loadMyData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.candidateId]);

  const handleRectifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setNotice(null);
    const payload: Record<string, unknown> = {
      area_text: areaText.trim() || undefined,
      job_type: jobType,
      has_ebike: hasEbike === 'yes' ? true : hasEbike === 'no' ? false : null,
      start_text: startText.trim() || undefined,
      experience_text: experienceText.trim() || undefined,
      health_cert: healthCert,
    };
    const dsar = await contractApi.executeDsar(session.candidateId, 'rectify', session.sessionToken, payload);
    const res = dsar.result as { candidate?: CandidateContractDTO } | null;
    if (res?.candidate) {
      setViewedProfile(res.candidate);
      updateCandidateLocal(res.candidate);
      syncForm(res.candidate);
    }
    setNotice('您的个人信息更正已保存并同步至后端档案。');
    setActiveTab('view');
  };

  const handleExportCopy = async () => {
    if (!session) return;
    setNotice(null);
    const dsar = await contractApi.executeDsar(session.candidateId, 'export_copy', session.sessionToken);
    const bundle = dsar.result ?? {
      exported_at: new Date().toISOString(),
      candidate: viewedProfile,
    };
    setExportPreview(JSON.stringify(bundle, null, 2));
    platform.downloadJsonFile(`rider-personal-data-${session.candidateId}.json`, bundle);
    setNotice('个人信息 JSON 副本已生成并触发下载，下方亦可直接核对内容。');
  };

  const handleWithdrawConfirm = async () => {
    await withdrawConsentAndPurge('求职者在隐私自助中心撤回授权并要求立即删除');
    setWithdrawOpen(false);
    navigate('consent');
  };

  const handleContactHuman = async () => {
    if (session) {
      const ho = await triggerHandoff('privacy_center_human_support');
      if (ho) {
        setNotice(`已为您提交隐私与人工客服工单（${ho.id}），您也可直接拨打 ${SUPPORT_HOTLINE}。`);
        return;
      }
    }
    platform.makePhoneCall(SUPPORT_HOTLINE);
  };

  return (
    <main className="page-container" data-testid="privacy-page">
      <section className="hero-card hero-card--compact">
        <h1 className="hero-card__title">个人信息自助与隐私中心</h1>
        <p className="hero-card__subtitle">
          依据《个人信息保护法》，您可在此行使查阅、更正、获取副本及撤回授权立即删除四项权利，或随时联系人工客服。
        </p>
      </section>

      {notice && (
        <div className="alert-card alert-card--success" role="status" data-testid="privacy-notice">
          {notice}
        </div>
      )}

      {!session ? (
        <section className="info-card" data-testid="privacy-empty-state">
          <h2>当前无活跃个人档案</h2>
          <p>您的本地缓存与会话为空，未在本设备留存任何报名信息。</p>
          <div className="action-grid">
            <button type="button" className="btn btn--primary" onClick={() => navigate('consent')}>
              返回告知同意页
            </button>
            <a
              href={`tel:${SUPPORT_HOTLINE}`}
              className="btn btn--secondary"
              onClick={() => platform.makePhoneCall(SUPPORT_HOTLINE)}
            >
              联系人工客服 {SUPPORT_HOTLINE}
            </a>
          </div>
        </section>
      ) : (
        <>
          <nav className="tab-bar" aria-label="隐私自助功能切换">
            <button
              type="button"
              className={`tab-btn ${activeTab === 'view' ? 'tab-btn--active' : ''}`}
              onClick={() => {
                setActiveTab('view');
                void loadMyData();
              }}
              data-testid="privacy-tab-view"
            >
              1. 查看信息
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'rectify' ? 'tab-btn--active' : ''}`}
              onClick={() => setActiveTab('rectify')}
              data-testid="privacy-tab-rectify"
            >
              2. 更正信息
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'export' ? 'tab-btn--active' : ''}`}
              onClick={() => setActiveTab('export')}
              data-testid="privacy-tab-export"
            >
              3. 下载副本
            </button>
          </nav>

          {activeTab === 'view' && (
            <section className="info-card" data-testid="privacy-view-panel">
              <div className="section-head">
                <h2 className="section-title">我已提交的报名信息（脱敏展示）</h2>
                <button
                  type="button"
                  className="link-btn"
                  disabled={loadingView}
                  onClick={() => void loadMyData()}
                >
                  {loadingView ? '刷新中…' : '刷新'}
                </button>
              </div>
              <dl className="profile-dl">
                <div className="profile-dl__row">
                  <dt>称呼（加密脱敏）</dt>
                  <dd data-testid="pv-name">{viewedProfile?.name_masked || '未填写'}</dd>
                </div>
                <div className="profile-dl__row">
                  <dt>手机号（加密脱敏）</dt>
                  <dd data-testid="pv-phone">{viewedProfile?.phone_masked || '未填写'}</dd>
                </div>
                <div className="profile-dl__row">
                  <dt>出生年月</dt>
                  <dd data-testid="pv-birth">{viewedProfile?.birth_ym || '未填写'}</dd>
                </div>
                <div className="profile-dl__row">
                  <dt>意向区域</dt>
                  <dd data-testid="pv-area">{viewedProfile?.area_text || '未填写'}</dd>
                </div>
                <div className="profile-dl__row">
                  <dt>岗位意向</dt>
                  <dd data-testid="pv-job">{JOB_TYPE_LABEL[viewedProfile?.job_type ?? 'undecided']}</dd>
                </div>
                <div className="profile-dl__row">
                  <dt>电动车情况</dt>
                  <dd data-testid="pv-ebike">
                    {viewedProfile?.has_ebike === true
                      ? '自带电动车'
                      : viewedProfile?.has_ebike === false
                        ? '暂无/考虑租车'
                        : '未填写'}
                  </dd>
                </div>
                <div className="profile-dl__row">
                  <dt>到岗时间</dt>
                  <dd data-testid="pv-start">{viewedProfile?.start_text || '未填写'}</dd>
                </div>
                <div className="profile-dl__row">
                  <dt>配送经验</dt>
                  <dd data-testid="pv-exp">{viewedProfile?.experience_text || '未填写'}</dd>
                </div>
                <div className="profile-dl__row">
                  <dt>健康证状态</dt>
                  <dd data-testid="pv-health">{HEALTH_CERT_LABEL[viewedProfile?.health_cert ?? 'unknown']}</dd>
                </div>
                <div className="profile-dl__row">
                  <dt>来源渠道 / 同意版本</dt>
                  <dd data-testid="pv-consent">
                    {session.sourceChannel} · {session.consentVersion}（
                    {consents[0]?.consented_at || session.consentAt}）
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {activeTab === 'rectify' && (
            <section className="info-card" data-testid="privacy-rectify-panel">
              <h2 className="section-title">更正我的报名信息</h2>
              <form className="rectify-form" onSubmit={handleRectifySubmit}>
                <label className="form-field">
                  <span>意向区域（街道级）</span>
                  <input
                    type="text"
                    value={areaText}
                    onChange={(e) => setAreaText(e.target.value)}
                    placeholder="例如：海淀区中关村街道"
                    data-testid="rectify-area-input"
                  />
                </label>

                <label className="form-field">
                  <span>岗位意向</span>
                  <select
                    value={jobType}
                    onChange={(e) => setJobType(e.target.value as JobType)}
                    data-testid="rectify-job-select"
                  >
                    <option value="fulltime">全职骑手</option>
                    <option value="parttime">兼职众包</option>
                    <option value="undecided">暂未确定</option>
                  </select>
                </label>

                <label className="form-field">
                  <span>电动车情况</span>
                  <select
                    value={hasEbike}
                    onChange={(e) => setHasEbike(e.target.value)}
                    data-testid="rectify-ebike-select"
                  >
                    <option value="yes">自带电动车</option>
                    <option value="no">暂无/考虑租车</option>
                    <option value="unknown">暂不填写</option>
                  </select>
                </label>

                <label className="form-field">
                  <span>到岗时间</span>
                  <input
                    type="text"
                    value={startText}
                    onChange={(e) => setStartText(e.target.value)}
                    placeholder="例如：下周一可上岗"
                    data-testid="rectify-start-input"
                  />
                </label>

                <label className="form-field">
                  <span>配送经验</span>
                  <input
                    type="text"
                    value={experienceText}
                    onChange={(e) => setExperienceText(e.target.value)}
                    placeholder="例如：有1年外卖配送经验"
                    data-testid="rectify-exp-input"
                  />
                </label>

                <label className="form-field">
                  <span>健康证状态</span>
                  <select
                    value={healthCert}
                    onChange={(e) => setHealthCert(e.target.value as HealthCertStatus)}
                    data-testid="rectify-health-select"
                  >
                    <option value="holding">已持有有效健康证</option>
                    <option value="processing">办理中</option>
                    <option value="none">暂未办理</option>
                    <option value="unknown">未填写</option>
                  </select>
                </label>

                <button
                  type="submit"
                  className="btn btn--primary btn--block"
                  disabled={isSending}
                  data-testid="rectify-save-btn"
                >
                  保存更正信息
                </button>
              </form>
            </section>
          )}

          {activeTab === 'export' && (
            <section className="info-card" data-testid="privacy-export-panel">
              <h2 className="section-title">下载我的个人信息副本（JSON）</h2>
              <p className="muted-note">
                副本包含您的脱敏报名字段、告知同意版本与时间、预约记录，采用通用可读 JSON 格式导出。
              </p>
              <button
                type="button"
                className="btn btn--primary btn--block"
                disabled={isSending}
                onClick={() => void handleExportCopy()}
                data-testid="export-json-btn"
              >
                生成并下载 JSON 副本
              </button>
              {exportPreview && (
                <pre className="json-preview" tabIndex={0} role="region" aria-label="个人信息导出副本预览" data-testid="export-json-preview">
                  <code>{exportPreview}</code>
                </pre>
              )}
            </section>
          )}

          <section className="danger-card" aria-label="撤回授权并删除信息与联系人工">
            <h2 className="danger-card__title">4. 撤回授权并立即删除 &amp; 联系人工</h2>
            <p>
              撤回授权后，后端保险箱会立即销毁您的姓名/手机加密令牌与对话记录，前端同步清空全部本地缓存（localStorage / sessionStorage）与当前会话，操作不可恢复。
            </p>
            <div className="action-grid">
              <button
                type="button"
                className="btn btn--danger"
                disabled={isSending}
                onClick={() => setWithdrawOpen(true)}
                data-testid="withdraw-consent-btn"
              >
                撤回授权并立即删除
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                disabled={isSending}
                onClick={() => void handleContactHuman()}
                data-testid="privacy-contact-human-btn"
              >
                联系人工客服（{SUPPORT_HOTLINE}）
              </button>
            </div>
          </section>
        </>
      )}

      <ConfirmDialog
        open={withdrawOpen}
        title="确认撤回授权并永久删除全部信息？"
        description="点击确认后，系统将立即销毁您的个人档案、加密保险箱令牌、对话记录与有效预约，并清空当前浏览器全部本地缓存与会话状态。"
        confirmLabel="确认撤回并删除"
        cancelLabel="保留当前进度"
        destructive
        busy={isSending}
        onConfirm={() => void handleWithdrawConfirm()}
        onClose={() => setWithdrawOpen(false)}
      />
    </main>
  );
};
