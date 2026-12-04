import '@unocss/reset/tailwind-compat.css'
import 'uno.css'
import '@inkcube/ui/tokens.css'
import './styles/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { i18n } from './i18n'
import { router } from './router'
import App from './App.vue'

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.use(i18n)
app.mount('#app')
