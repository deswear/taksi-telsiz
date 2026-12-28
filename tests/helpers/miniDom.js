'use strict';

// Just enough DOM to run public/app.js against the real index.html in `node --test`, with no dependency.
// Supported selectors: #id, .class, [attr] (one at a time). Anything else throws instead of silently matching nothing.

const VOID_TAGS = new Set(['meta', 'link', 'input', 'br', 'hr', 'img']);
const decode = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

function matcher(selector) {
  let m;
  if ((m = selector.match(/^#([\w-]+)$/))) return (el) => el.id === m[1];
  if ((m = selector.match(/^\.([\w-]+)$/))) return (el) => el.classList.contains(m[1]);
  if ((m = selector.match(/^\[([\w-]+)\]$/))) return (el) => el.attributes.has(m[1]);
  throw new Error(`miniDom does not support selector: ${selector}`);
}

class EventTargetLite {
  constructor() {
    this.handlers = {};
  }
  addEventListener(type, fn) {
    (this.handlers[type] ||= []).push(fn);
  }
  /** Runs the listeners like a browser would and waits for async ones. Returns the event. */
  async fire(type, init = {}) {
    const event = { type, target: this, defaultPrevented: false, ...init };
    event.preventDefault = () => {
      event.defaultPrevented = true;
    };
    for (let node = this; node; node = node.parentNode) {
      await Promise.all((node.handlers[type] || []).map((fn) => fn(event)));
    }
    return event;
  }
}

class TextNode {
  constructor(text) {
    this.textContent = String(text);
  }
}

class Element extends EventTargetLite {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attributes = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.ownValue = undefined;
    this.hidden = false;
    this.checked = false;
    this.disabled = false;
    const el = this;
    this.classList = {
      list: () => el.className.split(/\s+/).filter(Boolean),
      contains: (c) => this.classList.list().includes(c),
      add: (c) => this.classList.toggle(c, true),
      remove: (c) => this.classList.toggle(c, false),
      toggle(c, force = !this.contains(c)) {
        const rest = this.list().filter((x) => x !== c);
        el.className = (force ? [...rest, c] : rest).join(' ');
      },
    };
    this.dataset = new Proxy({}, {
      get: (_, key) => this.getAttribute('data-' + String(key).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())) ?? undefined,
    });
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  get id() {
    return this.getAttribute('id') || '';
  }
  set id(v) {
    this.setAttribute('id', v);
  }
  get className() {
    return this.getAttribute('class') || '';
  }
  set className(v) {
    this.setAttribute('class', v);
  }
  get value() {
    if (this.ownValue !== undefined) return this.ownValue;
    if (this.tagName === 'SELECT') return this.childNodes.find((c) => c.tagName === 'OPTION')?.value ?? '';
    return this.getAttribute('value') ?? '';
  }
  set value(v) {
    this.ownValue = String(v);
  }
  get firstChild() {
    return this.childNodes[0] || null;
  }
  appendChild(node) {
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }
  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] || null;
  }
  get children() {
    return this.childNodes.filter((c) => c instanceof Element);
  }
  insertBefore(node, reference) {
    node.parentNode = this;
    this.childNodes.splice(reference ? this.childNodes.indexOf(reference) : this.childNodes.length, 0, node);
    return node;
  }
  replaceChildren(...nodes) {
    this.childNodes = [];
    nodes.forEach((n) => this.appendChild(n));
  }
  removeChild(node) {
    this.childNodes.splice(this.childNodes.indexOf(node), 1);
    node.parentNode = null;
    return node;
  }
  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(text) {
    this.childNodes = text === '' ? [] : [new TextNode(text)];
  }
  descendants() {
    return this.childNodes.flatMap((c) => (c instanceof Element ? [c, ...c.descendants()] : []));
  }
  querySelectorAll(selector) {
    return this.descendants().filter(matcher(selector));
  }
  closest(selector) {
    const test = matcher(selector);
    let node = this;
    while (node instanceof Element && !test(node)) node = node.parentNode;
    return node instanceof Element ? node : null;
  }
}

function parseHtml(html) {
  const root = new Element('#root');
  let current = root;
  const tokens = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|[^<]+/gi;
  for (const [token, closing, opening, attrs] of html.matchAll(tokens)) {
    if (closing) {
      if (current.tagName !== closing.toUpperCase()) throw new Error(`Unbalanced HTML at </${closing}>`);
      current = current.parentNode;
    } else if (opening) {
      const el = current.appendChild(new Element(opening));
      for (const [, name, value] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
        el.setAttribute(name, decode(value || ''));
        if (name === 'hidden' || name === 'checked' || name === 'disabled') el[name] = true;
      }
      if (!VOID_TAGS.has(opening.toLowerCase())) current = el;
    } else if (!token.startsWith('<!')) {
      if (token.trim()) current.appendChild(new TextNode(decode(token.trim())));
    }
  }
  if (current !== root) throw new Error(`Unclosed <${current.tagName}>`);
  return root;
}

function createDocument(html) {
  const root = parseHtml(html);
  return {
    title: '',
    documentElement: root.childNodes.find((c) => c.tagName === 'HTML'),
    createElement: (tag) => new Element(tag),
    createElementNS: (_ns, tag) => new Element(tag),
    createTextNode: (text) => new TextNode(text),
    getElementById: (id) => root.querySelectorAll('#' + id)[0] || null,
    querySelectorAll: (selector) => root.querySelectorAll(selector),
  };
}

module.exports = { createDocument, EventTargetLite };
