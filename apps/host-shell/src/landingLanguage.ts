import { applyLandingLanguage } from '@vietlearning/state/landing';

const url = new URL(window.location.href);
const lang = url.searchParams.get('lang');
if (lang === 'vi' || lang === 'en') {
  applyLandingLanguage(lang);
  url.searchParams.delete('lang');
  window.history.replaceState(window.history.state, '', url);
}
