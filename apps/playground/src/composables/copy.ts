import { ref, onBeforeUnmount, onMounted, type Ref } from 'vue';
import { copy } from '../lib/clipboard';

/** copy(text) plus a `copied` flag that resets after a moment (for "Copied" feedback). */
export function useCopy(ms = 1600) {
  const copied = ref(false);
  let timer = 0;
  async function run(text: string) {
    await copy(text);
    copied.value = true;
    clearTimeout(timer);
    timer = window.setTimeout(() => (copied.value = false), ms);
  }
  onBeforeUnmount(() => clearTimeout(timer));
  return { copied, copy: run };
}

/**
 * The copy buttons inside pre-rendered code blocks (docs, snippets): one delegated listener
 * on the container. The button gets `.copied` for a moment.
 */
export function useCodeCopy(root: Ref<HTMLElement | null>) {
  async function onClick(e: MouseEvent) {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-copy]');
    if (!btn) return;
    const code = btn.parentElement?.querySelector('pre code, pre');
    if (!code) return;
    await copy((code as HTMLElement).innerText.replace(/\n$/, ''));
    btn.classList.add('copied');
    setTimeout(() => btn.classList.remove('copied'), 1600);
  }
  onMounted(() => root.value?.addEventListener('click', onClick));
  onBeforeUnmount(() => root.value?.removeEventListener('click', onClick));
}
