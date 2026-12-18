import { randomInt, randomUUID } from 'node:crypto';
import { and, desc, eq, gt, lte, or } from 'drizzle-orm';
import {
  CHALLENGE_CHOICES, CHALLENGE_LENGTH, type FriendChallenge, type FriendChallengeAction
} from '@vietlearning/contracts/api/friend-challenge';
import { schema, type Db, type DbProvider } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { isBlockedEitherWay, lockUsers } from './blocks.js';
import { eligibilityError, freshChatEligibility } from './eligibility.js';

const { contentReleases, friendChallenges, friendships } = schema;
type Round = typeof friendChallenges.$inferSelect;
type Pair = typeof friendships.$inferSelect;
const mine = (user: string) => or(eq(friendships.userA, user), eq(friendships.userB, user));
const other = (pair: Pair, user: string) => pair.userA === user ? pair.userB : pair.userA;
const unavailable = () => new GatewayError(404, 'challenge_unavailable');
const stale = () => new GatewayError(409, 'challenge_changed');
const missingContent = () => new GatewayError(409, 'challenge_content_unavailable');

export function countCorrect(questions: Round['questions'], answers: readonly number[]) {
  return questions.reduce((sum, q, i) => sum + Number(q.correct === answers[i]), 0);
}

function shuffle<T>(items: T[]): T[] {
  for (let n = items.length - 1; n > 0; n--) {
    const i = randomInt(n + 1);
    [items[n], items[i]] = [items[i]!, items[n]!];
  }
  return items;
}

/** Chỉ lấy từ snapshot đã phát hành, không đọc hàng chờ duyệt. Bỏ cả hai phía nếu trùng từ/nghĩa. */
export async function pinQuestions(db: Db): Promise<Pick<Round, 'questions' | 'version'>> {
  const [release] = await db.select({ version: contentReleases.version, snapshot: contentReleases.snapshot })
    .from(contentReleases).orderBy(desc(contentReleases.version)).limit(1);
  const words = (release?.snapshot as { words?: unknown } | undefined)?.words;
  if (!release || !Array.isArray(words)) throw missingContent();
  const candidates: { vi: string; en: string }[] = [];
  const counts = new Map<string, number>();
  const normalize = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ');
  for (const entry of words) {
    if (entry?.reviewed !== true || typeof entry.vi !== 'string' || typeof entry.en !== 'string') continue;
    const vi = normalize(entry.vi), en = normalize(entry.en);
    if (!vi || vi.length > 120 || !en || en.length > 120) continue;
    for (const key of ['vi:' + vi.toLowerCase(), 'en:' + en.toLowerCase()]) counts.set(key, (counts.get(key) ?? 0) + 1);
    candidates.push({ vi, en });
  }
  const pool = candidates.filter(({ vi, en }) =>
    counts.get('vi:' + vi.toLowerCase()) === 1 && counts.get('en:' + en.toLowerCase()) === 1);
  if (pool.length < Math.max(CHALLENGE_CHOICES, CHALLENGE_LENGTH)) throw missingContent();
  const questions = shuffle(pool).slice(0, CHALLENGE_LENGTH).map(({ vi, en }) => {
    const alternatives = shuffle(pool.filter((item) => item.en !== en)).slice(0, CHALLENGE_CHOICES - 1);
    const options = shuffle([en, ...alternatives.map((item) => item.en)]);
    return { prompt: vi, options, correct: options.indexOf(en) };
  });
  return { version: release.version, questions };
}

/** Chỉ chiếu trạng thái của người đang xem, không trả đáp án, ID người dùng hay điểm lẻ. */
function present(row: Round, isA: boolean): FriendChallenge {
  const base = { friendshipId: row.friendshipId, roundId: row.roundId, version: row.version, expiresAt: row.expiresAt.toISOString() };
  if (row.status === 'closed') return { ...base, state: 'closed' };
  if (row.status === 'invited') return { ...base, state: row.invitedByA === isA ? 'outgoing' : 'incoming' };
  const myScore = isA ? row.scoreA : row.scoreB;
  const peerScore = isA ? row.scoreB : row.scoreA;
  if (myScore === null) return { ...base, state: 'play', questions: row.questions.map(({ prompt, options }) => ({ prompt, options })) };
  if (peerScore === null) return { ...base, state: 'waiting' };
  return { ...base, state: 'result', mine: myScore, theirs: peerScore };
}

async function guard(db: Db, user: string, now: Date) {
  const result = await freshChatEligibility(db, user, now);
  if (!result.ok) throw eligibilityError(result.reason);
}
async function visible(db: Db, user: string, pair: Pair, now: Date) {
  const peer = other(pair, user);
  return (await freshChatEligibility(db, peer, now)).ok && !(await isBlockedEitherWay(db, user, peer));
}

/**
 * Dùng lượt dọn mỗi giờ sẵn có, không cần người chơi quay lại. Không thêm bộ hẹn giờ.
 * Nếu tắt sau khi từng bật: dọn nốt các vòng cũ; khi bảng trống thì không truy vấn tiếp.
 */
export function challengeExpirySweep(provider: DbProvider, enabled: boolean) {
  let drained = false;
  return async (now: Date) => {
    if (!enabled && drained) return;
    const db = await provider.get();
    if (!enabled) {
      // Đọc tối đa một mốc hạn theo chỉ mục. Cờ cố định trong suốt lần chạy Gateway.
      const [last] = await db.select({ expiresAt: friendChallenges.expiresAt }).from(friendChallenges)
        .orderBy(desc(friendChallenges.expiresAt)).limit(1);
      if (!last) { drained = true; return; }
      await db.delete(friendChallenges).where(lte(friendChallenges.expiresAt, now));
      drained = last.expiresAt <= now;
      return;
    }
    await db.delete(friendChallenges).where(lte(friendChallenges.expiresAt, now));
  };
}

export async function listChallenges(db: Db, user: string, now: Date) {
  await guard(db, user, now);
  const rows = await db.select({ pair: friendships, round: friendChallenges }).from(friendChallenges)
    .innerJoin(friendships, eq(friendChallenges.friendshipId, friendships.id))
    .where(and(mine(user), gt(friendChallenges.expiresAt, now))).orderBy(desc(friendChallenges.expiresAt));
  const rounds: FriendChallenge[] = [];
  for (const { pair, round } of rows) {
    if (await visible(db, user, pair, now)) rounds.push(present(round, pair.userA === user));
  }
  return { rounds };
}

export async function changeChallenge(db: Db, user: string, friendshipId: string, body: FriendChallengeAction, clock: () => Date) {
  return db.transaction(async (tx) => {
    const where = and(eq(friendships.id, friendshipId), mine(user));
    const [found] = await tx.select().from(friendships).where(where);
    if (!found) throw unavailable();
    // Cùng thứ tự khóa với thao tác chặn/kết bạn. Đọc lại sau khi chờ để phát hiện việc hủy kết bạn.
    await lockUsers(tx, found.userA, found.userB);
    const [pair] = await tx.select().from(friendships).where(where).for('update');
    if (!pair) throw unavailable();
    const key = eq(friendChallenges.friendshipId, friendshipId);
    const [row] = await tx.select().from(friendChallenges).where(key).for('update');
    const now = clock();
    await guard(tx, user, now);
    if (!(await visible(tx, user, pair, now))) throw unavailable();
    const isA = pair.userA === user;
    if (body.action === 'invite') {
      if (row && row.expiresAt > now) {
        if (row.invitedByA === isA && row.status === 'invited') return present(row, isA);
        throw stale();
      }
      const fields = {
        ...await pinQuestions(tx), invitedByA: isA, status: 'invited' as const, roundId: randomUUID(),
        scoreA: null, scoreB: null, expiresAt: new Date(now.getTime() + 86_400_000)
      };
      const [next] = await tx.insert(friendChallenges).values({ ...fields, friendshipId })
        .onConflictDoUpdate({ target: friendChallenges.friendshipId, set: fields }).returning();
      return present(next!, isA);
    }
    if (!row || row.roundId !== body.roundId || row.expiresAt <= now) throw stale();
    if (row.status === 'closed') {
      if (body.action === 'decline') return present(row, isA);
      throw stale();
    }
    let changes: Partial<Pick<Round, 'status' | 'scoreA' | 'scoreB'>>;
    if (body.action === 'decline') {
      if (row.scoreA !== null && row.scoreB !== null) throw stale();
      changes = { status: 'closed', scoreA: null, scoreB: null };
    } else if (body.action === 'accept') {
      if (isA === row.invitedByA) throw stale();
      if (row.status === 'accepted') return present(row, isA);
      changes = { status: 'accepted' };
    } else {
      if (row.status !== 'accepted') throw stale();
      // Gửi lại sau khi mất phản hồi: chỉ trả trạng thái; kể cả chọn khác cũng không được chấm lần hai.
      if ((isA ? row.scoreA : row.scoreB) !== null) return present(row, isA);
      const score = countCorrect(row.questions, body.answers);
      changes = isA ? { scoreA: score } : { scoreB: score };
    }
    const [next] = await tx.update(friendChallenges).set(changes).where(key).returning();
    return present(next!, isA);
  });
}
