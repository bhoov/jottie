// Wait for the app's first render before inspecting the article. No framework imports are needed.
import { mountReview } from './review.js'

const initial = JSON.parse(document.getElementById('bloggie-review-data').textContent)
function mount() {
  const root = initial.selector ? document.querySelector(initial.selector)
    : document.querySelector('article') || document.querySelector('main') || document.body
  if (!root || !root.querySelector('p,h1,h2,h3,h4,h5,h6,li,blockquote,table,pre,img,figure,svg,video,canvas,[data-review-target]')) return false
  mountReview(root, { page: initial.page, initial })
  return true
}

function start() {
  if (mount()) return
  const observer = new MutationObserver(() => {
    if (mount()) observer.disconnect()
  })
  observer.observe(document.body, { childList: true, subtree: true })
  setTimeout(() => {
    observer.disconnect()
    if (document.querySelector('.br-bar')) return
    const message = document.createElement('p')
    message.textContent = 'No reviewable content found. Check the page and the --selector option.'
    document.body.prepend(message)
  }, 10000)
}

if (document.readyState === 'complete') start()
else window.addEventListener('load', start, { once: true })
