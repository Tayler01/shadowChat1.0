/** Reserve horizontal and downward swipes for the runner only. */
export function isRunnerRoute(url: string, origin: string) {
  try {
    const route = new URL(url);
    return route.origin === origin && route.searchParams.get('view') === 'games'
      && route.searchParams.get('experience') === 'shadow-runner';
  } catch {
    return false;
  }
}
