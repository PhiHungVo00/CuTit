import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@vietlearning/ui';
import { useI18n } from './i18n.js';
import { CaseDialog } from './ops.js';

export type UnsavedScope = 'default' | 'content' | 'course' | 'unit' | 'settings';

type UnsavedContextValue = {
  managed: boolean;
  setDirty(id: string, scope: UnsavedScope, dirty: boolean): void;
  hasDirty(scope?: UnsavedScope): boolean;
  confirmDiscard(action: () => void, scope?: UnsavedScope): void;
  clearAll(): void;
};

const defaultContext: UnsavedContextValue = {
  managed: false,
  setDirty: () => undefined,
  hasDirty: () => false,
  confirmDiscard: (action) => action(),
  clearAll: () => undefined,
};

const UnsavedContext = createContext<UnsavedContextValue>(defaultContext);

export function useUnsaved() {
  return useContext(UnsavedContext);
}

/** Ghi nhận một trình soạn đang có thay đổi chưa lưu vào kho dùng chung (và gắn beforeunload khi dùng độc lập). */
export function useUnsavedFlag(dirty: boolean, scope: UnsavedScope = 'default') {
  const { managed, setDirty } = useUnsaved();
  const id = useId();

  useEffect(() => {
    if (!managed) return;
    setDirty(id, scope, dirty);
    return () => setDirty(id, scope, false);
  }, [managed, setDirty, id, scope, dirty]);

  useEffect(() => {
    if (managed || !dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [managed, dirty]);
}

/** Hộp thoại dùng chung hỏi "Bỏ thay đổi chưa lưu?" (Ở lại / Bỏ thay đổi). */
export function UnsavedConfirmDialog({ open, onStay, onDiscard }: {
  open: boolean;
  onStay(): void;
  onDiscard(): void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  return (
    <CaseDialog open={open} onClose={onStay} labelledBy={titleId} className="release-confirm">
      <h2 id={titleId}>{t('unsavedTitle')}</h2>
      <p>{t('unsavedHint')}</p>
      <div className="row gap content-actions">
        <Button type="button" variant="secondary" onClick={onStay}>{t('unsavedStay')}</Button>
        <Button type="button" variant="danger" onClick={onDiscard}>{t('unsavedDiscard')}</Button>
      </div>
    </CaseDialog>
  );
}

/** Kho dùng chung theo dõi thay đổi chưa lưu trong toàn trang quản trị. */
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, UnsavedScope>());
  const pendingAction = useRef<(() => void) | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const hasDirty = useCallback((scope?: UnsavedScope) => {
    if (!scope) return entries.current.size > 0;
    for (const value of entries.current.values()) {
      if (value === scope) return true;
    }
    return false;
  }, []);

  const setDirty = useCallback((id: string, scope: UnsavedScope, dirty: boolean) => {
    if (dirty) entries.current.set(id, scope);
    else entries.current.delete(id);
  }, []);

  const clearAll = useCallback(() => {
    entries.current.clear();
    pendingAction.current = null;
    setConfirmOpen(false);
  }, []);

  const confirmDiscard = useCallback((action: () => void, scope?: UnsavedScope) => {
    if (!hasDirty(scope)) {
      action();
      return;
    }
    pendingAction.current = action;
    setConfirmOpen(true);
  }, [hasDirty]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (entries.current.size === 0) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const value = useMemo<UnsavedContextValue>(
    () => ({ managed: true, setDirty, hasDirty, confirmDiscard, clearAll }),
    [setDirty, hasDirty, confirmDiscard, clearAll],
  );

  const stay = () => {
    pendingAction.current = null;
    setConfirmOpen(false);
  };

  const discard = () => {
    const action = pendingAction.current;
    pendingAction.current = null;
    setConfirmOpen(false);
    action?.();
  };

  return (
    <UnsavedContext.Provider value={value}>
      {children}
      <UnsavedConfirmDialog open={confirmOpen} onStay={stay} onDiscard={discard} />
    </UnsavedContext.Provider>
  );
}
