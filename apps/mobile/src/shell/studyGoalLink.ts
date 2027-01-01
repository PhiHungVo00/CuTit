const studyGoalHashes = ['#ct-week-sum', '#ct-goal', '#ct-reminder'];

export function isStudyGoalHash(hash: string): boolean {
  return studyGoalHashes.includes(hash);
}

export function splitRouteHash(route: string): [route: string, hash: string] {
  const index = route.indexOf('#');
  return index < 0 ? [route, ''] : [route.slice(0, index), route.slice(index)];
}

export function isStudyGoalLink(route: string): boolean {
  const [path, hash] = splitRouteHash(route);
  return path === '/' && isStudyGoalHash(hash);
}
