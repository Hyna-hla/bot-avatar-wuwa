// ES module entry. The three scripts next to this file are classic scripts (they also work
// from a plain <script> tag, over file://), and publish window.AVATAR_PROMPTS,
// window.AvatarMaker and window.AvatarStore. Importing this file runs them in that order
// and re-exports what they published.
import './avatar-prompts.js';
import './avatar-maker.js';
import './avatar-layers.js';
import './avatar-store.js';

export const prompts = window.AVATAR_PROMPTS;
export const AvatarMaker = window.AvatarMaker;
export const AvatarStore = window.AvatarStore;
