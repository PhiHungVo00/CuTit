import { useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { GatewayRequestError, request, send as sendGateway } from '@vietlearning/api-client';
import {
  FEEDBACK_LIMITS,
  FeedbackCreateMetaSchema,
  FeedbackCreateResponseSchema,
  MyFeedbackListSchema,
  type FeedbackKind,
  type MyFeedback,
} from '@vietlearning/contracts/api';
import { session, authErrorMessage, onAccountLocked } from '../auth/session';
import { useUnreadBadge } from '../push/useUnreadBadge';
import { learnerFullMessages, settingsFullMessages } from '../i18n/learner';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { getAppVersion, getNativeAppBuild } from '../update/appInfo';
import { readFeedbackDraft, saveFeedbackDraft, beginFeedbackSend, acknowledgeFeedbackSend, type FeedbackInput } from './feedbackDraftStore';
import { canPickFeedbackPhoto, dropFeedbackPhoto, pickFeedbackPhoto, type FeedbackPhoto } from './feedbackPhotos';
import {
  canPickFeedbackVideo, dropFeedbackVideo, feedbackClock, feedbackVideoError, pickFeedbackVideo, type FeedbackVideo,
} from './feedbackVideo';
import { uploadFeedback } from './uploadFeedback';
import { DetailPage } from './DetailParts';
import {
  MockHeroArt,
  PrefRadioGroup,
  PrimaryButton,
  QuietButton,
  SettingPaper,
  WebField,
  WebMockCard,
} from './WebControls';
import type { SubRouteProps } from './index';

type FeedbackKey = Parameters<ReturnType<typeof learnerFullMessages.useT>>[0];

/** Mã lỗi Gateway → câu dễ hiểu, cùng bảng với `errorKey` của web. */
const SEND_ERRORS: Record<string, FeedbackKey> = {
  feedback_limit: 'fbErrLimit',
  file_too_large: 'fbErrBig',
  file_type: 'fbErrFileType',
  too_many_files: 'fbErrTooMany',
  storage_full: 'fbErrStorage',
};

function sendErrorKey(err: unknown): FeedbackKey | undefined {
  const { code, kind } = (err ?? {}) as { code?: string; kind?: string };
  if (code && Object.hasOwn(SEND_ERRORS, code)) return SEND_ERRORS[code];
  return kind === 'offline' || kind === 'timeout' ? 'fbErrOffline' : undefined;
}

export function FeedbackPage({ onBack, open, previousRoute }: SubRouteProps) {
  const t = learnerFullMessages.useT();
  const lang = useUiLanguage();
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [photos, setPhotos] = useState<FeedbackPhoto[]>([]);
  const [picking, setPicking] = useState(false);
  const [clip, setClip] = useState<FeedbackVideo>();
  const [progress, setProgress] = useState(0);
  // Ảnh và video chỉ ở trên màn này: đổi tài khoản, gửi xong hay rời màn là xóa bản tạm.
  const photosRef = useRef<FeedbackPhoto[]>([]);
  const keepPhotos = (next: FeedbackPhoto[]) => { photosRef.current = next; setPhotos(next); };
  const clipRef = useRef<FeedbackVideo | undefined>(undefined);
  const keepClip = (next?: FeedbackVideo) => { clipRef.current = next; setClip(next); };
  const deleteFiles = () => {
    photosRef.current.forEach(dropFeedbackPhoto);
    if (clipRef.current) dropFeedbackVideo(clipRef.current);
  };
  const dropFiles = () => { deleteFiles(); keepPhotos([]); keepClip(); };
  const scope = useRef<{ userId:string;kind:'guest'|'account' }|null>(null);
  const generation=useRef(0);
  const active=useRef<AbortController|null>(null);
  const value=useRef<FeedbackInput>({kind:'bug',body:''});
  const readyRef=useRef(false);
  // Chưa có phiên mà bấm Gửi: app tạo khách như web. Bài đang viết và tệp đính kèm đi theo đúng khách vừa tạo.
  const creatingGuest=useRef(false);
  const loading=useRef<Promise<void>>(Promise.resolve());
  const route = previousRoute === '/tro-giup' ? '/tro-giup' : '/ho-so';
  const version=getAppVersion();
  const build=getNativeAppBuild();
  const length = [...body.trim()].length;
  const charCount = [...body].length;
  // iOS text multipart is supported by Gateway; its separate native feedback
  // attachment path still needs end-to-end proof. Keep Android files unchanged.
  const attachmentsAvailable = Platform.OS === 'android';
  const canSend =
    (attachmentsAvailable || Platform.OS === 'ios') && ready &&
    (attachmentsAvailable || (!photos.length && !clip)) &&
    length >= FEEDBACK_LIMITS.bodyMin &&
    length <= FEEDBACK_LIMITS.bodyMax && body.length<=FEEDBACK_LIMITS.bodyMax &&
    status !== 'sending' && !picking;
  const sessionError=lang==='en'?'Your session expired. Please sign in again.':'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.';
  const ambiguous=lang==='en'?'The previous submission was not confirmed. Check My feedback before sending again.':'Chưa xác nhận lần gửi trước. Kiểm tra Góp ý của tôi trước khi gửi lại.';

  useEffect(()=>{
    let mounted=true;
    const invalidate=(carry=false)=>{
      generation.current++;
      active.current?.abort();active.current=null;
      scope.current=null;readyRef.current=false;
      if(carry){setReady(false);return generation.current;}
      value.current={kind:'bug',body:''};
      dropFiles();
      setKind('bug');setBody('');setStatus('idle');setError('');setUncertain(false);setReady(false);
      return generation.current;
    };
    const load=async(carry=false)=>{
      const revision=invalidate(carry);
      const current=()=>mounted&&generation.current===revision;
      try{
        const owner=await session.info();
        if(!current())return;
        if(owner){
          const draft=await readFeedbackDraft(owner.userId);
          const confirmed=await session.info();
          if(!current()||confirmed?.userId!==owner.userId||confirmed?.kind!==owner.kind)return;
          scope.current={userId:owner.userId,kind:owner.kind};
          if(carry)await saveFeedbackDraft(owner.userId,value.current);
          else if(draft){
            value.current={kind:draft.kind,body:draft.body};
            setKind(draft.kind);setBody(draft.body);setUncertain(Boolean(draft.attempt));
          }
        }
        if(current()){readyRef.current=true;setReady(true);}
      }catch{
        if(current())setError(authErrorMessage(new Error('feedback-draft-unavailable')));
      }
    };
    const off=session.onUserChange(event=>{loading.current=load(creatingGuest.current&&event?.reason==='guest');});
    const before=session.onBeforeEnd(async()=>{if(mounted)invalidate();});
    const locked=onAccountLocked(()=>{if(mounted)invalidate();});
    loading.current=load();
    return()=>{mounted=false;generation.current++;deleteFiles();photosRef.current=[];clipRef.current=undefined;scope.current=null;readyRef.current=false;active.current?.abort();active.current=null;off();before();locked();};
  // The selected owner, not a locale rerender, defines the whole draft lifecycle.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);

  const update=(next:FeedbackInput)=>{
    if(!readyRef.current||active.current)return;
    const previous=value.current;
    value.current=next;setKind(next.kind);setBody(next.body);
    if(previous.body!==next.body||previous.kind!==next.kind)setUncertain(false);
    const owner=scope.current, revision=generation.current;
    if(owner)void saveFeedbackDraft(owner.userId,next).catch(()=>{
      if(generation.current===revision)setError(authErrorMessage(new Error('feedback-draft-unavailable')));
    });
    // No session: input remains volatile. Never acquire/attach a new guest implicitly.
  };

  const addPhoto = async () => {
    if (Platform.OS !== 'android' || picking || active.current || photosRef.current.length >= FEEDBACK_LIMITS.images) return;
    const revision = generation.current;
    setError('');
    setPicking(true);
    try {
      const photo = await pickFeedbackPhoto();
      if (!photo) return;
      if (generation.current === revision) keepPhotos([...photosRef.current, photo]);
      else dropFeedbackPhoto(photo);
    } catch (err) {
      if (generation.current === revision)
        setError(t(err instanceof Error && err.message === 'image_too_large' ? 'fbErrImageBig' : 'fbErrImageRead'));
    } finally {
      setPicking(false);
    }
  };

  const addVideo = async () => {
    if (Platform.OS !== 'android' || picking || active.current || clipRef.current) return;
    const revision = generation.current;
    setError('');
    setPicking(true);
    try {
      const video = await pickFeedbackVideo();
      if (!video) return;
      if (generation.current === revision) keepClip(video);
      else dropFeedbackVideo(video);
    } catch (err) {
      if (generation.current === revision) setError(t(feedbackVideoError(err)));
    } finally {
      setPicking(false);
    }
  };

  const send = async () => {
    const platform = Platform.OS;
    if (!readyRef.current||active.current||(platform!=='android'&&platform!=='ios')) return;
    const unsupportedFiles=()=>platform==='ios'&&(photosRef.current.length>0||Boolean(clipRef.current));
    if(unsupportedFiles()){setError(t('fbErrOther'));return;}
    if(!scope.current&&!creatingGuest.current){
      creatingGuest.current=true;setStatus('sending');setError('');
      try{
        await session.getToken();
        await loading.current;
      }catch(err){
        const key=sendErrorKey(err);
        setError(key?t(key):sessionError);return;
      }finally{creatingGuest.current=false;setStatus('idle');}
    }
    const owner=scope.current, revision=generation.current, input={...value.current};
    if(!owner){setError(sessionError);return;}
    if(unsupportedFiles()){setError(t('fbErrOther'));return;}
    if(!build||version==='0.0.0'){setError(t('fbErrOther'));return;}
    const meta = FeedbackCreateMetaSchema.safeParse({
      ...input,
      context: {
        appVersion: version,
        build: String(build),
        platform,
        osVersion: String(Platform.Version),
        locale: lang,
        route,
        recentRoutes: [route],
      },
    });
    if (!meta.success) return;
    const controller=new AbortController();
    active.current=controller;setError('');setProgress(0);setStatus('sending');
    const current=()=>generation.current===revision&&scope.current===owner&&active.current===controller&&!controller.signal.aborted;
    const confirm=async()=>{
      if(!current())throw new Error('session-changed');
      const actual=await session.info();
      if(!current()||actual?.userId!==owner.userId||actual.kind!==owner.kind)throw new Error('session-changed');
    };
    try {
      await confirm();
      if(unsupportedFiles())throw new Error('feedback-files-unavailable');
      const pending=await beginFeedbackSend(owner.userId,input);
      await confirm();
      setUncertain(true);
      const form=new FormData();
      form.append('meta',JSON.stringify(meta.data));
      const files=[...photosRef.current,...(clipRef.current?[clipRef.current]:[])];
      if(platform==='ios'&&files.length)throw new Error('feedback-files-unavailable');
      for(const {uri,name,type} of files)form.append('files',{uri,name,type});
      const getToken=async(rejected?:string)=>{
        await confirm();
        const token=await session.getUserToken(owner,rejected);
        await confirm();return token;
      };
      if(files.length)await uploadFeedback(form,{signal:controller.signal,getToken,onProgress:ratio=>{if(current())setProgress(ratio);}});
      else await request('/v1/feedback',{
        method:'POST',body:form,schema:FeedbackCreateResponseSchema,signal:controller.signal,getToken,
      });
      await confirm();
      // A server ACK is genuine even if local removal fails. Keep the unresolved
      // durable attempt in that case; reopening warns, never auto-resends.
      try{await acknowledgeFeedbackSend(pending);}catch{/* no fabricated clear */}
      if(!current())return;
      setStatus('done');setUncertain(false);value.current={kind:input.kind,body:''};setBody('');dropFiles();
    } catch (err) {
      if(current()){const key=sendErrorKey(err);setError(key?t(key):authErrorMessage(err));setStatus('idle');}
    } finally {
      if(active.current===controller)active.current=null;
    }
  };

  const attached = t('fbAttached', {
    version: version==='0.0.0'?'—':version,
    build: build?String(build):'—',
    os: `${Platform.OS} ${String(Platform.Version)}`,
    lang: t(lang === 'en' ? 'fbLang.en' : 'fbLang.vi'),
    route,
  });

  return (
    <DetailPage
      title={t('fbTitle')}
      eyebrow={t('fbEyebrow')}
      back={t('fbBackToProfile')}
      withArrowIcon={false}
      onBack={onBack}
    >
      <WebMockCard
        eyebrow={t('fbEyebrow')}
        title={t('fbHeroTitle')}
        copy={t('fbHeroCopy')}
        prop="letter-note-prop"
        actions={
          <>
            <QuietButton label={t('fbMine')} onPress={() => open('/gop-y/cua-toi')} />
            {status === 'done' ? (
              <QuietButton label={t('fbAnother')} onPress={() => setStatus('idle')} />
            ) : null}
          </>
        }
      >
        {status === 'done' ? (
          <View style={styles.cautionBox}>
            <Text style={styles.cautionTitle}>{t('fbThanks')}</Text>
          </View>
        ) : (
          <View style={styles.form}>
            <PrefRadioGroup<FeedbackKind>
              tint
              legend={t('fbKindLegend')}
              value={kind}
              disabled={!ready || status === 'sending'}
              options={(['bug', 'idea', 'other'] as FeedbackKind[]).map(value => ({
                value,
                label: t(`fbKind.${value}`),
              }))}
              onChange={kind => update({...value.current,kind})}
            />

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{t('fbBodyLabel')}</Text>
              <WebField
                tint
                accessibilityLabel={t('fbBodyLabel')}
                placeholder={t('fbBodyHint')}
                multiline
                numberOfLines={5}
                value={body}
                editable={ready && status !== 'sending'}
                maxLength={FEEDBACK_LIMITS.bodyMax}
                onChangeText={body => update({...value.current,body})}
              />
              <Text style={styles.countText}>
                {t('fbCount', { n: charCount, max: FEEDBACK_LIMITS.bodyMax })}
              </Text>
            </View>

            {attachmentsAvailable || photos.length > 0 || clip ? (<View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{t('fbAttachLegend')}</Text>
              {photos.length > 0 || clip ? (
                <View style={styles.photoRow}>
                  {photos.map((photo, i) => (
                    <View key={photo.uri} style={styles.photo}>
                      <Image source={{ uri: photo.uri }} accessibilityLabel={t('fbImageAlt', { n: i + 1 })} style={styles.photoImage} />
                      <Pressable
                        testID={`feedback-photo-remove-${i}`}
                        accessibilityRole="button"
                        accessibilityLabel={t('fbRemoveImage', { n: i + 1 })}
                        disabled={status === 'sending'}
                        hitSlop={10}
                        onPress={() => {
                          dropFeedbackPhoto(photo);
                          keepPhotos(photosRef.current.filter(item => item !== photo));
                        }}
                        style={styles.photoRemove}
                      >
                        <Text style={styles.photoRemoveText}>✕</Text>
                      </Pressable>
                    </View>
                  ))}
                  {clip ? (
                    <View style={styles.clip}>
                      <Text style={styles.clipText}>▶ {t('fbVideoItem', { time: feedbackClock(clip.durationMs) })}</Text>
                      <Pressable
                        testID="feedback-video-remove"
                        accessibilityRole="button"
                        accessibilityLabel={t('fbRemoveVideo')}
                        disabled={status === 'sending'}
                        hitSlop={10}
                        onPress={() => {
                          dropFeedbackVideo(clip);
                          keepClip();
                        }}
                        style={styles.photoRemove}
                      >
                        <Text style={styles.photoRemoveText}>✕</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ) : null}
              <View style={styles.attachRow}>
                {attachmentsAvailable && canPickFeedbackPhoto() ? (
                  <Pressable
                    testID="feedback-photo-add"
                    accessibilityRole="button"
                    disabled={!ready || picking || status === 'sending' || photos.length >= FEEDBACK_LIMITS.images}
                    onPress={() => void addPhoto()}
                    style={[
                      styles.attachButton,
                      (picking || status === 'sending' || photos.length >= FEEDBACK_LIMITS.images) && styles.attachDisabled,
                    ]}
                  >
                    <Text style={styles.attachButtonText}>＋ {t('fbAddImage')}</Text>
                  </Pressable>
                ) : null}
                {attachmentsAvailable && canPickFeedbackVideo ? (
                  <Pressable
                    testID="feedback-video-add"
                    accessibilityRole="button"
                    disabled={!ready || picking || status === 'sending' || Boolean(clip)}
                    onPress={() => void addVideo()}
                    style={[styles.attachButton, (picking || status === 'sending' || clip) && styles.attachDisabled]}
                  >
                    <Text style={styles.attachButtonText}>＋ {t('fbAddVideo')}</Text>
                  </Pressable>
                ) : null}
              </View>
              {picking ? <Text accessibilityLiveRegion="polite" style={styles.note}>{t('fbPreparing')}</Text> : null}
              <Text style={styles.note}>{t('fbVideoNote')}</Text>
            </View>) : null}

            <View style={styles.attachedBox}>
              <Text style={styles.attachedText}>{attached}</Text>
            </View>
            <Text style={styles.privacyText}>{t('fbPrivacy')}</Text>

            {uncertain ? <Text style={styles.note}>{ambiguous}</Text> : null}
            {error ? <Text style={styles.errorBox}>{error}</Text> : null}
            {status === 'sending' && (photos.length > 0 || clip) ? (
              <View
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={t('fbProgress', { p: Math.round(progress * 100) })}
                style={styles.progress}
              >
                <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
              </View>
            ) : null}

            <PrimaryButton
              fullWidth
              label={status === 'sending' ? t('fbSending') : t('fbSend')}
              disabled={!canSend}
              onPress={() => void send()}
            />
          </View>
        )}
      </WebMockCard>
    </DetailPage>
  );
}

type FeedbackReadScope = {
  generation: number;
  owner: { userId: string; kind: 'guest' | 'account' } | null;
  controller: AbortController;
  reading: Set<string>;
};
type FeedbackReadView = { scope: FeedbackReadScope; items: MyFeedback[] };

export function MyFeedbackPage({ onBack, open }: SubRouteProps) {
  const t = learnerFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const [view, setView] = useState<FeedbackReadView>();
  const [expanded, setExpanded] = useState<string>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [badgeRevision, setBadgeRevision] = useState(0);
  const generation = useRef(0);
  const activeScope = useRef<FeedbackReadScope | null>(null);

  // Re-read the existing shared unread store only after an actual current-owner 204.
  useUnreadBadge('feedback', badgeRevision > 0, badgeRevision ? `feedback-read-${badgeRevision}` : undefined);
  const current = (scope: FeedbackReadScope) => activeScope.current === scope &&
    generation.current === scope.generation && !scope.controller.signal.aborted && !session.blockedReason();
  const invalidate = (update = true) => {
    generation.current++;
    activeScope.current?.controller.abort();
    activeScope.current = null;
    if (update) {
      setView(undefined);
      setExpanded(undefined);
      setError('');
      setBadgeRevision(0);
    }
  };
  const confirm = async (scope: FeedbackReadScope) => {
    if (!current(scope) || !scope.owner) throw new Error('session-changed');
    const actual = await session.info();
    if (!current(scope)) throw new Error('session-changed');
    if (actual?.userId !== scope.owner.userId || actual.kind !== scope.owner.kind) {
      // A missed or delayed session notification must not keep old content visible.
      invalidate();
      throw new Error('session-changed');
    }
  };
  const boundToken = (scope: FeedbackReadScope) => async (rejected?: string) => {
    await confirm(scope);
    const token = await session.getUserToken(scope.owner!, rejected);
    await confirm(scope);
    return token;
  };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      invalidate();
      const scope: FeedbackReadScope = {
        generation: generation.current, owner: null, controller: new AbortController(), reading: new Set(),
      };
      activeScope.current = scope;
      try {
        const owner = await session.info();
        if (!current(scope)) return;
        if (!owner) { setView({ scope, items: [] }); return; }
        scope.owner = { userId: owner.userId, kind: owner.kind };
        await confirm(scope);
        const response = await request('/v1/feedback/mine', {
          schema: MyFeedbackListSchema,
          signal: scope.controller.signal,
          getToken: boundToken(scope),
        });
        await confirm(scope);
        if (current(scope)) setView({ scope, items: response.items });
      } catch (err) {
        if (current(scope)) setError(authErrorMessage(err));
      }
    };
    const off = session.onUserChange(() => { if (mounted) void load(); });
    const before = session.onBeforeEnd(async () => { if (mounted) invalidate(); });
    const locked = onAccountLocked(() => { if (mounted) invalidate(); });
    void load();
    return () => { mounted = false; invalidate(false); off(); before(); locked(); };
    // A retry starts a new generation; locale rerenders do not replace an authenticated operation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);

  const currentView = view && current(view.scope) ? view : undefined;
  const items = currentView?.items;
  const statusLabel = (s: MyFeedback['status']) =>
    s === 'done' && lang !== 'en' ? 'Đã xử lý' : t(`fbStatus.${s}`);
  const show = async (item: MyFeedback, scope: FeedbackReadScope) => {
    if (!current(scope)) return;
    try {
      await confirm(scope);
      setExpanded(prev => prev === item.id ? undefined : item.id);
      if (!item.unread || scope.reading.has(item.id)) return;
      scope.reading.add(item.id);
      try {
        const response = await sendGateway(`/v1/feedback/${encodeURIComponent(item.id)}/read`, 'POST', undefined,
          scope.controller.signal, undefined, false, { getToken: boundToken(scope) });
        if (response.status !== 204) throw new GatewayRequestError('contract', 'Gateway trả phản hồi đánh dấu đã đọc không hợp lệ');
        await confirm(scope);
        if (!current(scope)) return;
        setView(prev => prev?.scope === scope ? {
          ...prev, items: prev.items.map(entry => entry.id === item.id ? { ...entry, unread: false } : entry),
        } : prev);
        setBadgeRevision(n => n + 1);
      } finally {
        scope.reading.delete(item.id);
      }
    } catch (err) {
      if (current(scope)) setError(authErrorMessage(err));
    }
  };
  return (
    <DetailPage
      title={t('fbMineTitle')}
      eyebrow={t('fbMineEyebrow')}
      subtitle={t('fbMineHeroCopy')}
      headerRight={<MockHeroArt prop="letter-note-prop" />}
      back={t('fbBackToForm')}
      withArrowIcon={false}
      onBack={onBack}
    >
      <SettingPaper>
        {!items && !error ? <Text style={styles.note}>{t('fbLoading')}</Text> : null}
        {error ? (
          <View style={styles.form}>
            <Text style={styles.errorBox}>{t('fbLoadErr')}</Text>
            <QuietButton
              label={t('retry')}
              onPress={() => {
                setError('');
                setRevision(value => value + 1);
              }}
            />
          </View>
        ) : null}
        {items?.length === 0 ? (
          <View style={[styles.cautionBox, styles.emptyCaution]}>
            <Text style={styles.cautionTitle}>{t('fbEmpty')}</Text>
            <Text style={styles.emptyHint}>{t('fbEmptyHint')}</Text>
            <View style={styles.emptyAction}>
              <QuietButton label={t('fbNew')} onPress={() => open('/gop-y')} />
            </View>
          </View>
        ) : null}
        {items && items.length > 0 ? (
          <View style={styles.itemList}>
            {items.map(item => (
              <View key={item.id} style={styles.itemCard}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: expanded === item.id }}
                  onPress={() => { if (currentView) void show(item, currentView.scope); }}
                  style={styles.itemHead}
                >
                  <Text style={styles.itemTitle}>
                    {t(`fbKind.${item.kind}`)} · {statusLabel(item.status)}
                    {item.unread ? ` · ${ts('rowFeedbackDot')}` : ''}
                  </Text>
                  <Text style={styles.note}>
                    {new Date(item.createdAt).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN')}
                  </Text>
                </Pressable>
                {expanded === item.id ? (
                  <View style={styles.itemBody}>
                    <Text style={styles.bodyText}>{item.body}</Text>
                    {item.events.map((event, index) => (
                      <View key={`${event.at}:${index}`} style={styles.eventBox}>
                        <Text style={styles.eventMeta}>
                          {new Date(event.at).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN')}
                          {event.status ? ` · ${statusLabel(event.status)}` : ''}
                        </Text>
                        {event.message ? <Text style={styles.bodyText}>{event.message}</Text> : null}
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </SettingPaper>
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  form: { gap: 12 },
  fieldGroup: { gap: 5 },
  fieldLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.inkSoft,
    includeFontPadding: false,
  },
  countText: {
    alignSelf: 'flex-end',
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingVertical: 6 },
  photo: { width: 64, height: 64 },
  clip: {
    height: 64, minWidth: 64, justifyContent: 'center', borderRadius: 12, paddingHorizontal: 12,
    backgroundColor: theme.colors.surface2,
  },
  clipText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: theme.colors.ink },
  attachRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  progress: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: theme.colors.line },
  progressFill: { height: 8, backgroundColor: theme.colors.accent },
  photoImage: { width: 64, height: 64, borderRadius: 12, resizeMode: 'cover' },
  photoRemove: {
    position: 'absolute', top: -8, right: -8, width: 24, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.heading,
  },
  photoRemoveText: { fontFamily: theme.fonts.bodyBold, fontSize: 12, lineHeight: 16, color: theme.colors.canvas },
  attachButton: {
    alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', borderRadius: 12, borderWidth: 2, borderStyle: 'dashed',
    borderColor: theme.colors.lineStrong, paddingHorizontal: 12, backgroundColor: theme.colors.surface,
  },
  attachDisabled: { opacity: 0.5 },
  attachButtonText: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: theme.colors.ink },
  attachedBox: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    padding: 12,
  },
  attachedText: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  privacyText: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  cautionBox: {
    padding: 12,
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.dangerInk,
    borderRadius: 9,
  },
  cautionTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  emptyCaution: {
    gap: 4,
  },
  emptyHint: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  emptyAction: {
    paddingTop: 10,
  },
  itemList: {
    gap: 8,
  },
  itemCard: {
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    borderRadius: 16,
    backgroundColor: theme.colors.surface,
    padding: 12,
    gap: 8,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  emptyTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    color: theme.colors.ink,
  },
  errorBox: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: 12,
    padding: 12,
  },
  itemHead: { gap: 3 },
  itemTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  itemBody: { gap: 8 },
  bodyText: {
    fontFamily: theme.fonts.body,
    fontSize: 14.5,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  eventBox: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 10,
    padding: 10,
    gap: 3,
  },
  eventMeta: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12.5,
    color: theme.colors.inkMuted,
  },
});
