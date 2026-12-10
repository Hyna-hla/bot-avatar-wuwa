```jsx
import { BotAvatar } from '@bot-avatar/react'
import mika from './mika.json' // a pack made with the Maker

export default function Hello() {
  return <BotAvatar pack={mika} track="page" style={{ width: 200 }} />
}
```
