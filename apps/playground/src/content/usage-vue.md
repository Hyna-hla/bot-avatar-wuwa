```vue
<script setup>
import { BotAvatar } from '@bot-avatar/vue'
import mika from './mika.json' // a pack made with the Maker
</script>

<template>
  <BotAvatar :pack="mika" track="page" style="width: 200px" />
</template>
```
