import { finishedRegularPath, getCourse, lessonSupported } from '@vietlearning/content';
import { DailyQuest } from '@vietlearning/mfe-learner';
import { useProgress } from '@vietlearning/state/progress';

export default function DailyQuestPanel() {
  const finished = useProgress(s => finishedRegularPath(getCourse(), lessonSupported, s.lessons, s.testedOut));
  return <DailyQuest finished={finished} />;
}
