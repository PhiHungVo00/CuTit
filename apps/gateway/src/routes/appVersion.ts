import type { FastifyPluginAsync } from 'fastify';
import { AppCapabilitiesResponseSchema, GatewayAppVersionQuerySchema, GatewayAppVersionResponseSchema } from '@vietlearning/contracts/api';
import { parseOr400, respond } from '../lib/validate.js';
import { EMPTY_CHANNEL, type AppVersionStore } from '../services/appVersion/store.js';
import { isAnyAiPaused, type RuntimeSettings } from '../services/admin/runtimeSettings.js';
import { computeStatus } from '../services/appVersion/updateGate.js';

/** Gợi ý client chờ 6 giờ mới hỏi lại */
const CHECK_AFTER_SEC = 21_600;

/** GET /v1/app/version?channel=&build= — công khai (scope riêng, rate limit theo IP ở app.ts), không cache */
export const appVersionRoutes: FastifyPluginAsync<{
  store: AppVersionStore;
  settings?: RuntimeSettings;
  clock?: () => Date;
}> = async (server, { store, settings, clock = () => new Date() }) => {
  // Same public IP-rate-limited app scope as version; no token, user lookup or guest creation.
  server.get('/capabilities', async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    const dailyQuest = await settings?.dailyQuestAvailability();
    if (dailyQuest === undefined) return reply.status(503).send({ error: 'app_capabilities_unavailable' });
    return respond(AppCapabilitiesResponseSchema, { dailyQuest });
  });

  server.get('/version', async (req, reply) => {
    const q = parseOr400(GatewayAppVersionQuerySchema, req.query, reply);
    if (!q) return reply;
    const currentSettings = await settings?.read();
    const { channel, build } = q;
    const ch = store.get()[channel] ?? EMPTY_CHANNEL;
    const nowMs = clock().getTime();
    const savedMaintenance = currentSettings?.overrides.maintenance;
    const maintenance =
      savedMaintenance && savedMaintenance.enabled && Date.parse(savedMaintenance.endsAt) > nowMs
        ? {
            message: { vi: savedMaintenance.vi, en: savedMaintenance.en },
            startsAt: savedMaintenance.startsAt,
            endsAt: savedMaintenance.endsAt
          }
        : null;
    const aiPaused = currentSettings ? isAnyAiPaused(currentSettings) : false;
    reply.header('cache-control', 'no-store');
    const isApkChannel = channel === 'apk' || channel === 'rn';
    return respond(GatewayAppVersionResponseSchema, {
      channel,
      latestBuild: ch.latestBuild,
      latestVersion: ch.latestVersion,
      minBuild: ch.minBuild,
      status: computeStatus(build, ch),
      notes: ch.notes,
      // Kênh web/play không bao giờ nhận tệp APK, bất kể cấu hình
      apkFile: isApkChannel ? ch.apkFile : null,
      downloadUrl: isApkChannel ? ch.downloadUrl : null,
      checkAfterSec: CHECK_AFTER_SEC,
      maintenance,
      aiPaused
    });
  });
};
