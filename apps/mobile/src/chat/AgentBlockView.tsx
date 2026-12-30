import { Pressable, Text, View } from 'react-native';
import type { AgentUIBlock, LegacyAgentUIBlockType } from '@vietlearning/contracts/api/chat';
import { conversationMessages } from '../i18n/tools';
import { ChatIcon, type ChatIconName } from './ChatIcon';
import { styles } from './styles';

/**
 * Dựng Agent UI Block thành thẻ CHỈ CÓ CHỮ (không bao giờ render HTML từ LLM — Nguyên tắc 6).
 * Đường dẫn cố định theo loại block, KHÔNG lấy URL từ payload (khớp `AgentBlockView.tsx` trên web).
 */
const AGENT_META: Record<
  LegacyAgentUIBlockType,
  { icon: ChatIconName; to: string; field: string }
> = {
  culture_pill: { icon: 'hoc', to: '/van-hoa', field: 'tip' },
  honorific_card: { icon: 'ban-be', to: '/xung-ho', field: 'note' },
  pitch_visualizer: { icon: 'loa', to: '/phat-am', field: 'note' },
  adaptive_drill: { icon: 'luyen-tap', to: '/luyen-tap', field: 'note' },
  dialect_switch: { icon: 'ngon-ngu', to: '/phuong-ngu', field: 'note' },
};

export function AgentBlockView({
  block,
  onOpenRoute,
}: {
  block: AgentUIBlock;
  onOpenRoute?: (route: string) => void;
}) {
  const t = conversationMessages.useT();
  if (block.type === 'quick_replies' || block.type === 'quiz_choice')
    return null;
  const meta = AGENT_META[block.type];
  const raw = block.payload[meta.field];
  const text = typeof raw === 'string' ? raw : null;
  return (
    <View accessibilityLabel={block.title} style={styles.agentCard}>
      <View style={styles.agentTitleRow}>
        <ChatIcon name={meta.icon} size={20} color="#29372F" />
        <Text style={styles.agentTitle}>{block.title}</Text>
      </View>
      {text ? <Text style={styles.agentText}>{text}</Text> : null}
      <Pressable
        accessibilityRole="link"
        accessibilityState={{ disabled: !onOpenRoute }}
        disabled={!onOpenRoute}
        onPress={onOpenRoute ? () => onOpenRoute(meta.to) : undefined}
        style={({ pressed }) => [styles.agentCta, pressed && styles.pressed]}
      >
        <Text style={styles.agentCtaText}>{t(`cta.${block.type}`)}</Text>
        <ChatIcon name="mui-ten-phai" size={16} color="#29372F" />
      </Pressable>
    </View>
  );
}
