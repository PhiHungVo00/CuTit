/** RN counterpart of the Web Tiến độ -> ReviewSession (not the separate /on-tap review). */
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { learnerFullMessages } from '../i18n/learner';
import { playSample, stopSample } from '../audio/playSample';
import { playSfx } from '../audio/appAudio';
import { theme } from '../theme';
import { SpeakerIcon } from './LessonIcons';
import { getLearningState, reviewCard, type SrsCard } from './learningStore';

const portraits = {
  'chan-dung': require('../assets/cutit/cutit-chan-dung.webp'),
  khen: require('../assets/cutit/cutit-khen.webp'),
  'dong-vien': require('../assets/cutit/cutit-dong-vien.webp'),
  'an-mung': require('../assets/cutit/cutit-an-mung.webp'),
} as const;
const GRADES = [{q:1,hint:true},{q:3,hint:true},{q:4,hint:false},{q:5,hint:true}] as const;
type Grade = typeof GRADES[number]['q'];

export function ProgressReviewSession({ cards, onClose, canReview }: {
  cards: SrsCard[];
  onClose(): void;
  canReview(): boolean;
}) {
  const t = learnerFullMessages.useT();
  const [queue] = useState(cards);
  const [index,setIndex] = useState(0);
  const [flipped,setFlipped] = useState(false);
  const [remembered,setRemembered] = useState(0);
  const [mood,setMood] = useState<keyof typeof portraits>('chan-dung');
  const active = useRef(true);
  const nextIndex = useRef(0);
  const played = useRef(false);
  const current = queue[index];
  // Parent owns the synchronous account boundary fence, including stale callbacks
  // captured by a native control before the old review has been unmounted.
  const allowed = () => active.current && canReview() && nextIndex.current === index;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (played.current) stopSample();
    };
  }, []);

  const close = () => {
    if (!allowed()) return;
    active.current = false;
    stopSample();
    played.current = false;
    onClose();
  };
  const listen = (slow: boolean) => {
    if (!current || !allowed()) return;
    played.current = true;
    void playSample(current.front, slow ? {baseRate:.85,slow:true} : {baseRate:.85}).catch(() => undefined);
  };
  const grade = (q: Grade) => {
    if (!flipped || !current || !allowed()) return;
    const existing = getLearningState().srs[current.itemRef];
    // A server/content refresh may remove or replace this snapshot card. Do not
    // count a nonexistent or different card as remembered; close the old queue.
    if (!existing || existing.front !== current.front || existing.back !== current.back) { close(); return; }
    nextIndex.current = index + 1;
    reviewCard(current.itemRef,q);
    const ok = q >= 3;
    if (ok) setRemembered(value=>value+1);
    if (played.current) stopSample();
    played.current = false;
    const last = index+1 >= queue.length;
    playSfx(last ? 'hoan_thanh' : ok ? 'dung' : 'sai');
    setMood(last ? 'an-mung' : ok ? 'khen' : 'dong-vien');
    setFlipped(false);
    setIndex(index+1);
    // The Tiến độ review only reschedules real SRS cards. Never grant XP,
    // streaks, attempts, verified ranking scores or fake provider results here.
  };

  if (!allowed()) return null;
  if (!current) return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Image source={portraits['an-mung']} style={styles.doneMascot} resizeMode="contain" accessible={false}/>
      <Text accessibilityRole="header" style={styles.doneTitle}>{t('reviewDone',{n:remembered,total:queue.length})}</Text>
      <Text style={styles.doneHint}>{t('reviewDoneHint')}</Text>
      <Pressable testID="progress-review-done" accessibilityRole="button" onPress={close} style={styles.primary}>
        <Text style={styles.primaryText}>{t('done')}</Text>
      </Pressable>
    </View>
  );
  return (
    <View testID="progress-review-card" style={styles.card}>
      <View style={styles.header}>
        <Image source={portraits[mood]} style={styles.mascot} resizeMode="contain" accessible={false}/>
        <Text style={styles.progress}>{t('reviewProgress',{i:index+1,total:queue.length})}</Text>
      </View>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.front}>{current.front}</Text>
      <View style={styles.controls}>
        <Pressable testID="progress-review-listen" accessibilityRole="button" accessibilityLabel={t('listen')} style={[styles.quiet,styles.listen]} onPress={()=>listen(false)}>
          <Text style={styles.quietText}>{t('listen')}</Text>
        </Pressable>
        <Pressable testID="progress-review-listen-slow" accessibilityRole="button" accessibilityLabel={t('listenSlow')} style={[styles.quiet,styles.slow]} onPress={()=>listen(true)}>
          <SpeakerIcon size={18} color={theme.colors.ink}/><Text style={styles.slowLabel}>0.75×</Text>
        </Pressable>
      </View>
      {!flipped ? (
        <Pressable testID="progress-review-flip" accessibilityRole="button" onPress={()=>{if(allowed())setFlipped(true);}} style={styles.primary}>
          <Text style={styles.primaryText}>{t('flip')}</Text>
        </Pressable>
      ) : (
        <>
          <Text accessibilityLiveRegion="polite" style={styles.back}>{current.back}</Text>
          <View style={styles.grades} accessibilityLabel={t('gradeQ')}>
            {GRADES.map(({q,hint})=>(
              <Pressable key={q} testID={`progress-review-grade-${q}`} accessibilityRole="button" accessibilityLabel={t(`grade.${q}`)} onPress={()=>grade(q)} style={[styles.grade,q===1&&styles.gradeDanger]}>
                <Text style={[styles.gradeText,q===1&&styles.dangerText]}>{t(`grade.${q}`)}</Text>
                {hint?<Text style={[styles.hint,q===1&&styles.dangerText]}>{t(`grade.${q}.hint` as 'grade.1.hint'|'grade.3.hint'|'grade.5.hint')}</Text>:null}
              </Pressable>
            ))}
          </View>
        </>
      )}
      <Pressable testID="progress-review-stop" accessibilityRole="button" onPress={close} style={styles.stop}>
        <Text style={styles.quietText}>{t('stopReview')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card:{backgroundColor:theme.colors.surface,borderColor:theme.colors.line,borderWidth:1,borderRadius:theme.radius.lg,padding:16,gap:12},
  header:{flexDirection:'row',alignItems:'center',gap:12},
  mascot:{width:56,height:56},
  progress:{fontFamily:theme.fonts.bodyBold,fontSize:12,lineHeight:17,color:theme.colors.inkMuted,letterSpacing:.6,textTransform:'uppercase',flex:1},
  front:{fontFamily:theme.fonts.display,fontSize:28,lineHeight:36,color:theme.colors.heading,textAlign:'center',paddingVertical:8},
  controls:{flexDirection:'row',gap:8},
  quiet:{minHeight:48,borderWidth:1,borderColor:theme.colors.lineStrong,backgroundColor:theme.colors.surface2,borderRadius:theme.radius.md,justifyContent:'center',alignItems:'center',flexDirection:'row',gap:6,paddingHorizontal:12},
  listen:{flex:1},slow:{minWidth:48},slowLabel:{fontFamily:theme.fonts.body,fontSize:12,color:theme.colors.ink},
  quietText:{fontFamily:theme.fonts.display,fontSize:15,color:theme.colors.ink,textAlign:'center'},
  primary:{backgroundColor:theme.colors.accent,borderRadius:theme.radius.md,borderBottomColor:theme.colors.btnEdge,borderBottomWidth:3,minHeight:48,alignItems:'center',justifyContent:'center',padding:10},
  primaryText:{fontFamily:theme.fonts.display,fontSize:16,color:theme.colors.accentInk,textAlign:'center'},
  back:{fontFamily:theme.fonts.body,fontSize:18,lineHeight:25,textAlign:'center',color:theme.colors.ink,backgroundColor:theme.colors.surface2,borderRadius:12,padding:12},
  grades:{flexDirection:'row',gap:6},
  grade:{flex:1,minWidth:0,minHeight:56,paddingVertical:6,paddingHorizontal:4,backgroundColor:theme.colors.surface2,borderColor:theme.colors.line,borderWidth:1,borderRadius:theme.radius.md,alignItems:'center',justifyContent:'center',gap:2},
  gradeDanger:{borderColor:theme.colors.danger,backgroundColor:theme.colors.dangerSoft},
  gradeText:{fontFamily:theme.fonts.display,fontSize:15,color:theme.colors.ink,textAlign:'center'},
  hint:{fontFamily:theme.fonts.body,fontSize:11,color:theme.colors.inkSoft,textAlign:'center'},
  dangerText:{color:theme.colors.dangerInk},
  stop:{minHeight:48,justifyContent:'center',alignItems:'center'},
  doneMascot:{width:120,height:120,alignSelf:'center'},
  doneTitle:{fontFamily:theme.fonts.display,fontSize:22,lineHeight:28,color:theme.colors.ink,textAlign:'center'},
  doneHint:{fontFamily:theme.fonts.body,fontSize:15,lineHeight:22,color:theme.colors.inkSoft,textAlign:'center'},
});
