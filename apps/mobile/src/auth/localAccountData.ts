import { resetSpeechPreferences } from '../audio/playSample';
import { syncStudyReminders } from '../lesson/studyReminders';
import { resetDeviceSettings } from '../more/deviceSettings';
import { resetGymListens } from '../more/toneGymModel';
import { clearAccountExports } from './accountExport';
import { clearLocalChatHistory } from '../chat/historyStore';

export async function clearLocalAccountData(ownerId?: string): Promise<void> {
  const results = await Promise.allSettled([
    resetSpeechPreferences(),
    resetDeviceSettings(ownerId).then(syncStudyReminders),
    resetGymListens(),
    clearAccountExports(),
    clearLocalChatHistory(ownerId),
  ]);
  const failed = results.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
}
