import { createRouter, createWebHashHistory } from 'vue-router';
import { t } from './i18n';

/** Wait (a little) for an element to appear: doc pages render after their chunk loads. */
function findId(id: string, tries = 30): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    const look = (n: number) => {
      const el = document.getElementById(id);
      if (el || n <= 0) return resolve(el);
      setTimeout(() => look(n - 1), 50);
    };
    look(tries);
  });
}

// Hash routing: the built site is static and works from any folder. A section inside a doc
// page is a second hash: #/docs/api#events.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('./views/HomeView.vue') },
    { path: '/docs', redirect: '/docs/getting-started' },
    { path: '/docs/:page', name: 'docs', component: () => import('./views/DocsView.vue') },
    { path: '/maker', name: 'maker', component: () => import('./views/MakerView.vue') },
    { path: '/new-maker', redirect: '/maker' },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
  async scrollBehavior(to, from, saved) {
    if (saved) return saved;
    if (to.hash) {
      const el = await findId(decodeURIComponent(to.hash.slice(1)));
      if (el) return { el, top: 72, behavior: to.path === from.path ? 'smooth' : 'auto' };
    }
    if (to.path === from.path) return false;
    return { top: 0 };
  },
});

// doc pages set their own title once loaded
router.afterEach((to) => {
  if (to.name !== 'docs') document.title = t('site.title');
});
