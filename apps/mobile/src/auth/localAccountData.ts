import { resetSpeechPreferences } from '../audio/playSample';
import { syncStudyReminders } from '../lesson/studyReminders';
import { resetDeviceSettings } from '../more/deviceSettings';
import { resetGymListens } from '../more/toneGymModel';
import { clearAccountExports } from './accountExport';

export async function clearLocalAccountData(): Promise<void> {
  const results = await Promise.allSettled([
    resetSpeechPreferences(),
    resetDeviceSettings().then(syncStudyReminders),
    resetGymListens(),
    clearAccountExports(),
  ]);
  const failed = results.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
}
