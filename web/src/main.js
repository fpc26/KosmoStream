import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'
import { detectLang, loadLang } from './i18n.js'

// Load the visitor's language strings before the first paint, so the page never flashes in English first.
loadLang(detectLang()).finally(() => {
  mount(App, {
    target: document.getElementById('app'),
  })
})
