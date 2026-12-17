// jsdom has no matchMedia; the ui lib's useIsMobile needs one. Desktop.
window.matchMedia = (query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})

// jsdom has no ResizeObserver; Radix's Tabs (used by EditListingDialog) reads
// a trigger's size with it on mount.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver =
  ResizeObserverStub as unknown as typeof ResizeObserver

// React Router's data routers create a Request per navigation with the
// AbortSignal of jsdom's AbortController. Node's own Request (Node 24)
// rejects any signal that isn't Node's, so tests drop it. Browsers have one
// AbortSignal, so the app itself is not affected.
const NodeRequest = globalThis.Request
globalThis.Request = class extends NodeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(input, init && { ...init, signal: undefined })
  }
}

// jsdom evaluates `:modal` very slowly (~0.5 s per call). floating-ui (used by
// Radix dropdowns and popovers) checks it for every ancestor on each position
// update, which stalls tests for seconds. Nothing in jsdom is ever a modal
// top-layer element, so answer it directly.
const nativeMatches = Element.prototype.matches
Element.prototype.matches = function (this: Element, selector: string) {
  if (selector === ':modal') return false
  return nativeMatches.call(this, selector)
}
