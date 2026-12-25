import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminClient } from '@vietlearning/api-client/admin';
import {
  AdminFeatureKeySchema,
  AdminRuntimeLimitKeySchema,
  type AdminFeatureKey,
  type AdminRuntimeLimitKey,
  type AdminSettings,
  type AdminSettingsUpdate
} from '@vietlearning/contracts/api';
import { useI18n, type T } from '../i18n.js';
import { CaseDialog, OpsGlyph } from '../ops.js';
import { errorText } from '../session.js';

type I18nKey = Parameters<T>[0];

const FEATURE_KEYS = AdminFeatureKeySchema.options;
const LIMIT_KEYS = AdminRuntimeLimitKeySchema.options;
const DEPENDENT_FEATURES = new Set<AdminFeatureKey>(['privateEvents', 'friendChallenges', 'diligence', 'push']);

const FEATURE_LABEL: Record<AdminFeatureKey, I18nKey> = {
  chat: 'feat_chat',
  liveCall: 'feat_liveCall',
  privateEvents: 'feat_privateEvents',
  friendChallenges: 'feat_friendChallenges',
  diligence: 'feat_diligence',
  push: 'feat_push'
};

const LIMIT_LABEL: Record<AdminRuntimeLimitKey, I18nKey> = {
  GLOBAL_MAX_TURNS_PER_DAY: 'settingsLimit_GLOBAL_MAX_TURNS_PER_DAY',
  GLOBAL_MAX_LLM_TOKENS_PER_DAY: 'settingsLimit_GLOBAL_MAX_LLM_TOKENS_PER_DAY',
  GLOBAL_MAX_STT_SECONDS_PER_DAY: 'settingsLimit_GLOBAL_MAX_STT_SECONDS_PER_DAY',
  GLOBAL_MAX_VISION_PER_DAY: 'settingsLimit_GLOBAL_MAX_VISION_PER_DAY',
  GLOBAL_MAX_LIVE_SECONDS_PER_DAY: 'settingsLimit_GLOBAL_MAX_LIVE_SECONDS_PER_DAY',
  LIVE_MAX_CALL_SECONDS: 'settingsLimit_LIVE_MAX_CALL_SECONDS',
  LIVE_MAX_SECONDS_PER_DAY: 'settingsLimit_LIVE_MAX_SECONDS_PER_DAY'
};

type FeatureDraft = Record<AdminFeatureKey, boolean>;
type LimitDraft = Record<AdminRuntimeLimitKey, string>;

function draftFrom(data: AdminSettings): { features: FeatureDraft; limits: LimitDraft } {
  const features = {} as FeatureDraft;
  for (const key of FEATURE_KEYS) {
    features[key] = data.ceilings[key] && data.overrides[key] !== false;
  }
  const limits = {} as LimitDraft;
  for (const key of LIMIT_KEYS) {
    const val = data.overrides[key];
    limits[key] = val === undefined ? '' : String(val);
  }
  return { features, limits };
}

/** Bật/tắt tạm thời từng tính năng và đặt trần hạn mức (chỉ owner). */
export function SettingsPage({ client }: { client: AdminClient }) {
  const { lang, t } = useI18n();
  const confirmTitleId = useId();
  const [data, setData] = useState<AdminSettings | null>(null);
  const [features, setFeatures] = useState<FeatureDraft | null>(null);
  const [limits, setLimits] = useState<LimitDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const seq = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  const applySettings = useCallback((next: AdminSettings) => {
    const d = draftFrom(next);
    setData(next);
    setFeatures(d.features);
    setLimits(d.limits);
  }, []);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
    setSaved(false);
    try {
      const next = await client.settings();
      if (mine === seq.current) applySettings(next);
    } catch (e) {
      if (mine === seq.current) setLoadError(errorText(tRef.current, e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [client, applySettings]);

  useEffect(() => {
    void load();
  }, [load]);

  const fmt = useCallback((n: number) => n.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US'), [lang]);

  const limitErrors = useMemo(() => {
    const out: Partial<Record<AdminRuntimeLimitKey, string>> = {};
    if (!data || !limits) return out;
    for (const key of LIMIT_KEYS) {
      const raw = limits[key].trim();
      if (!raw) continue;
      if (!/^\d+$/.test(raw)) {
        out[key] = t('settingsLimitBadNumber');
        continue;
      }
      const num = Number(raw);
      const max = data.ceilings[key];
      if (!Number.isSafeInteger(num)) {
        out[key] = t('settingsLimitBadNumber');
      } else if (num >= max) {
        out[key] = t('settingsLimitTooHigh', { max: fmt(max) });
      }
    }
    return out;
  }, [data, limits, t, fmt]);

  const hasErrors = Object.keys(limitErrors).length > 0;

  const { patch, changes, pausingChat } = useMemo(() => {
    const nextPatch: AdminSettingsUpdate = {};
    const list: Array<{ key: string; label: string; from: string; to: string }> = [];
    let nextPausingChat = false;
    if (!data || !features || !limits) return { patch: nextPatch, changes: list, pausingChat: nextPausingChat };

    for (const key of FEATURE_KEYS) {
      if (!data.ceilings[key]) continue;
      const savedOn = data.overrides[key] !== false;
      const nextOn = features[key];
      if (savedOn === nextOn) continue;
      nextPatch[key] = nextOn ? null : false;
      if (key === 'chat' && !nextOn) nextPausingChat = true;
      list.push({
        key,
        label: t(FEATURE_LABEL[key]),
        from: t(savedOn ? 'settingsFeatureOn' : 'settingsFeatureOff'),
        to: t(nextOn ? 'settingsFeatureOn' : 'settingsFeatureOff')
      });
    }

    for (const key of LIMIT_KEYS) {
      if (limitErrors[key]) continue;
      const raw = limits[key].trim();
      const savedVal = data.overrides[key];
      const nextVal = raw === '' ? undefined : Number(raw);
      if (savedVal === nextVal) continue;
      nextPatch[key] = nextVal === undefined ? null : nextVal;
      const max = data.ceilings[key];
      list.push({
        key,
        label: t(LIMIT_LABEL[key]),
        from: savedVal === undefined ? t('settingsLimitDefaultValue', { max: fmt(max) }) : fmt(savedVal),
        to: nextVal === undefined ? t('settingsLimitDefaultValue', { max: fmt(max) }) : fmt(nextVal)
      });
    }

    return { patch: nextPatch, changes: list, pausingChat: nextPausingChat };
  }, [data, features, limits, limitErrors, t, fmt]);

  const hasChanges = changes.length > 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!hasChanges || hasErrors || saving) return;
    setSaveError(null);
    setSaved(false);
    setConfirmOpen(true);
  };

  const confirmSave = async () => {
    if (!hasChanges || hasErrors || saving) return;
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const updated = await client.updateSettings(patch);
      applySettings(updated);
      setConfirmOpen(false);
      setSaved(true);
    } catch (e) {
      // Giữ nguyên mọi giá trị đang nhập để chủ app kiểm tra và thử lại
      setConfirmOpen(false);
      setSaveError(errorText(tRef.current, e));
    } finally {
      setSaving(false);
    }
  };

  const resetDraft = () => {
    if (!data) return;
    const d = draftFrom(data);
    setFeatures(d.features);
    setLimits(d.limits);
    setSaveError(null);
    setSaved(false);
  };

  const toggleFeature = (key: AdminFeatureKey, checked: boolean) => {
    setFeatures((prev) => (prev ? { ...prev, [key]: checked } : prev));
    setSaveError(null);
    setSaved(false);
  };

  const changeLimit = (key: AdminRuntimeLimitKey, value: string) => {
    setLimits((prev) => (prev ? { ...prev, [key]: value } : prev));
    setSaveError(null);
    setSaved(false);
  };

  return (
    <section aria-labelledby="settings-h" className="ops-panel">
      <header className="ops-panel-title">
        <div>
          <p className="eyebrow">{t('panelSettingsEyebrow')}</p>
          <h2 id="settings-h">{t('settingsTitle')}</h2>
        </div>
        <Button variant="secondary" disabled={loading || saving} onClick={() => void load()}>{t('settingsRefresh')}</Button>
      </header>

      {loadError ? (
        <div role="alert" className="error">
          {loadError} <button type="button" className="linklike" onClick={() => void load()}>{t('retry')}</button>
        </div>
      ) : null}

      {loading ? <p role="status" className="muted">{t('loading')}</p> : null}

      {!loading && !loadError && !data ? <p className="muted">{t('settingsEmpty')}</p> : null}

      {data && features && limits ? (
        <form onSubmit={handleSubmit} noValidate>
          <div className="metrics-grid">
            <section className="ops-block" aria-labelledby="settings-features-h">
              <h3 id="settings-features-h"><OpsGlyph name="sliders" />{t('settingsFeaturesTitle')}</h3>
              <p className="muted small settings-hint">{t('settingsFeaturesHint')}</p>
              <ul className="settings-list">
                {FEATURE_KEYS.map((key) => {
                  const serverOn = data.ceilings[key];
                  const on = serverOn && features[key];
                  const id = `setting-feat-${key}`;
                  const descId = `${id}-desc`;
                  const showCascadeNote = key === 'chat' && serverOn;
                  const showPausedByChat = serverOn && DEPENDENT_FEATURES.has(key) && on && !features.chat;
                  const describedBy = !serverOn || showCascadeNote || showPausedByChat ? descId : undefined;

                  return (
                    <li key={key} className="settings-row">
                      <div className="settings-row-copy">
                        <label htmlFor={id} className="settings-row-label">{t(FEATURE_LABEL[key])}</label>
                        {!serverOn ? (
                          <p id={descId} className="small muted">{t('settingsServerOffHint')}</p>
                        ) : showCascadeNote ? (
                          <p id={descId} className="small muted">{t('settingsChatCascadeHint')}</p>
                        ) : showPausedByChat ? (
                          <p id={descId} className="small muted">{t('settingsPausedByChat')}</p>
                        ) : null}
                      </div>
                      <div className="settings-switch-control">
                        <span className={on && !(DEPENDENT_FEATURES.has(key) && !features.chat) ? 'chip st-done' : 'chip'}>
                          {serverOn ? t(on ? 'settingsFeatureOn' : 'settingsFeatureOff') : t('settingsServerOff')}
                        </span>
                        <input
                          id={id}
                          type="checkbox"
                          role="switch"
                          className="settings-switch"
                          checked={on}
                          disabled={!serverOn || saving}
                          aria-describedby={describedBy}
                          onChange={(e) => toggleFeature(key, e.target.checked)}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="ops-block" aria-labelledby="settings-limits-h">
              <h3 id="settings-limits-h"><OpsGlyph name="chart" />{t('settingsLimitsTitle')}</h3>
              <p className="muted small settings-hint">{t('settingsLimitsHint')}</p>
              <ul className="settings-list">
                {LIMIT_KEYS.map((key) => {
                  const max = data.ceilings[key];
                  const val = limits[key];
                  const err = limitErrors[key];
                  const id = `setting-limit-${key}`;
                  const hintId = `${id}-hint`;
                  const errId = `${id}-err`;
                  const locked = max === 0 && val.trim() === '';

                  return (
                    <li key={key} className="settings-row settings-row-limit">
                      <div className="settings-row-copy">
                        <label htmlFor={id} className="settings-row-label">{t(LIMIT_LABEL[key])}</label>
                        <p id={hintId} className="small muted">
                          {max === 0 ? t('settingsLimitZeroHint') : t('settingsLimitMaxHint', { max: fmt(max) })}
                        </p>
                        {err ? <p id={errId} className="content-field-error">{err}</p> : null}
                      </div>
                      <input
                        id={id}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        className="settings-limit-input"
                        value={val}
                        disabled={locked || saving}
                        placeholder={t('settingsLimitPlaceholder', { max: fmt(max) })}
                        aria-invalid={Boolean(err) || undefined}
                        aria-describedby={err ? `${hintId} ${errId}` : hintId}
                        onChange={(e) => changeLimit(key, e.target.value)}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          {saveError ? <p role="alert" className="error settings-feedback">{saveError}</p> : null}
          {saved ? <p role="status" className="ok settings-feedback">{t('settingsSaved')}</p> : null}

          <div className="row gap content-actions">
            <Button type="submit" disabled={!hasChanges || hasErrors || saving}>{t('settingsSave')}</Button>
            {hasChanges ? (
              <Button type="button" variant="secondary" disabled={saving} onClick={resetDraft}>{t('settingsReset')}</Button>
            ) : null}
          </div>
        </form>
      ) : null}

      <CaseDialog open={confirmOpen} onClose={() => !saving && setConfirmOpen(false)} labelledBy={confirmTitleId} className="release-confirm">
        <h2 id={confirmTitleId}>{t('settingsConfirmTitle')}</h2>
        <p>{t('settingsConfirmHint')}</p>
        <ul className="settings-confirm-list">
          {changes.map((c) => (
            <li key={c.key}>
              <strong>{c.label}</strong>
              <span className="small muted">{t('settingsChangeArrow', { from: c.from, to: c.to })}</span>
            </li>
          ))}
        </ul>
        {pausingChat ? <p className="small muted">{t('settingsChatCascadeHint')}</p> : null}
        <div className="row gap content-actions">
          <Button type="button" variant="secondary" disabled={saving} onClick={() => setConfirmOpen(false)}>{t('settingsCancel')}</Button>
          <Button type="button" disabled={saving} onClick={() => void confirmSave()}>{t('settingsConfirmSave')}</Button>
        </div>
      </CaseDialog>
    </section>
  );
}
