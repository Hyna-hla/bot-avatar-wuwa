import { createApp } from 'vue';
import { BotAvatarPlugin } from '@bot-avatar/vue';
import App from './App.vue';
import { router } from './router';
import './styles/tokens.css';
import './styles/base.css';
import './styles/code.css';
import './styles/prose.css';

createApp(App).use(router).use(BotAvatarPlugin).mount('#app');
