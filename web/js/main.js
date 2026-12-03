import { html, render } from './lib.js';
import { App } from './components/app.js';
import { boot } from './store.js';

// Preact does not implement `autofocus` for elements inserted after load
// (modals, quick-add inputs, cell editors), so focus them as they appear.
new MutationObserver((mutations) => {
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.nodeType !== 1) continue;
      const el = node.hasAttribute('autofocus') ? node : node.querySelector('[autofocus]');
      if (el) {
        requestAnimationFrame(() => el.isConnected && el.focus());
        return;
      }
    }
  }
}).observe(document.body, { childList: true, subtree: true });

render(html`<${App} />`, document.getElementById('app'));
boot();
