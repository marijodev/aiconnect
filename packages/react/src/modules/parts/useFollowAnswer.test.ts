// The log follows a part that grows on its own, such as the details of a call that waits, while the visitor stays at
// the bottom. The hook runs here on a stand-in of React, as useAttachments.test.ts runs its hook: the part grows
// without a new render of the conversation. On main at e3c74ed, 28 December 2026, the log went to its end while the
// card still said "Loading…", and the growth left it there:
//
// AssertionError [ERR_ASSERTION]: the log follows the details that grew
// 400 !== 600

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { ModuleChat } from './useModuleChat.ts';

interface LogBox {
  scrollHeight: number;
  clientHeight: number;
  scrollTop: number;
  children: object[];
  querySelectorAll: (selector: string) => Element[];
}

interface Slot {
  cursor: number;
  cells: unknown[];
  pending: Array<() => void | (() => void)>;
  cleanups: Array<() => void>;
}

interface Observed {
  notify: () => void;
  connected: boolean;
}

const slot: Slot = { cursor: 0, cells: [], pending: [], cleanups: [] };
const observed: Observed[] = [];
Object.assign(globalThis, { followAnswerSlot: slot });

const reactStandIn = `
const slot = globalThis.followAnswerSlot;
export function useRef(initial) {
  const index = slot.cursor++;
  slot.cells[index] ??= { current: initial };
  return slot.cells[index];
}
export function useEffect(effect, deps) {
  const index = slot.cursor++;
  const previous = slot.cells[index];
  const changed = !previous || previous.deps === null || deps === undefined
    || deps.some((dep, i) => dep !== previous.deps[i]);
  if (changed) {
    slot.pending.push(effect);
  }
  slot.cells[index] = { deps: deps ?? null };
}
export const useLayoutEffect = useEffect;
`;

class ResizeObserverStandIn {
  #observed: Observed;
  constructor(callback: ResizeObserverCallback) {
    this.#observed = { notify: () => callback([], this as unknown as ResizeObserver), connected: true };
    observed.push(this.#observed);
  }
  observe(): void {
    this.#observed.connected = true;
  }
  unobserve(): void {}
  disconnect(): void {
    this.#observed.connected = false;
  }
}

class MutationObserverStandIn {
  observe(): void {}
  disconnect(): void {}
  takeRecords(): MutationRecord[] {
    return [];
  }
}

globalThis.ResizeObserver = ResizeObserverStandIn as unknown as typeof ResizeObserver;
globalThis.MutationObserver = MutationObserverStandIn as unknown as typeof MutationObserver;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.endsWith('/useFollowAnswer.ts') && specifier === 'react') {
      return { url: `data:text/javascript,${encodeURIComponent(reactStandIn)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { useFollowAnswer } = await import('./useFollowAnswer.ts');

function box(scrollHeight: number, clientHeight: number): LogBox {
  return { scrollHeight, clientHeight, scrollTop: 0, children: [{}], querySelectorAll: () => [] };
}

function chat(busy: boolean, turns = 1): ModuleChat {
  return { busy, turns: Array.from({ length: turns }, () => ({})), pendingQuestion: null } as unknown as ModuleChat;
}

// Draws the hook once. A later draw keeps the refs, and runs only the effects whose dependencies changed, as React
// does. The log's own ref stays the same object.
function conversation(log: LogBox) {
  slot.cursor = 0;
  slot.cells = [];
  slot.pending = [];
  slot.cleanups = [];
  observed.length = 0;
  const logRef = { current: log as unknown as HTMLDivElement };
  const useDraw = (next: ModuleChat) => {
    slot.cursor = 0;
    slot.pending = [];
    const onScroll = useFollowAnswer(logRef, next);
    for (const effect of slot.pending) {
      const cleanup = effect();
      if (typeof cleanup === 'function') {
        slot.cleanups.push(cleanup);
      }
    }
    return onScroll;
  };
  return {
    draw: useDraw,
    stop: () => {
      slot.cleanups.forEach((cleanup) => cleanup());
      slot.cleanups = [];
    },
  };
}

// The part grew, so every observer that still watches the log hears it.
function grow(): void {
  for (const sizes of observed) {
    if (sizes.connected) {
      sizes.notify();
    }
  }
}

test('a part that grows while the visitor follows brings the log back to its end', () => {
  const log = box(400, 200);
  const { draw } = conversation(log);
  draw(chat(true));
  assert.equal(log.scrollTop, 400);
  log.scrollHeight = 600;
  grow();
  assert.equal(log.scrollTop, 600, 'the log follows the details that grew');
});

test('a part that grows after the visitor scrolled up leaves the log where they left it', () => {
  const log = box(500, 200);
  const { draw } = conversation(log);
  const onScroll = draw(chat(true));
  assert.equal(log.scrollTop, 500);
  // 500 - 80 - 200 is 220, past the 56 pixels that still count as following.
  log.scrollTop = 80;
  onScroll();
  log.scrollHeight = 760;
  grow();
  assert.equal(log.scrollTop, 80);
});

test('a visitor within 56 pixels of the end still follows a part that grows, and one at 56 does not', () => {
  const near = box(400, 200);
  const nearChat = conversation(near);
  const onNear = nearChat.draw(chat(true));
  // 400 - 145 - 200 is 55, still following.
  near.scrollTop = 145;
  onNear();
  near.scrollHeight = 700;
  grow();
  assert.equal(near.scrollTop, 700);

  const away = box(400, 200);
  const awayChat = conversation(away);
  const onAway = awayChat.draw(chat(true));
  // 400 - 144 - 200 is 56, which is no longer following.
  away.scrollTop = 144;
  onAway();
  away.scrollHeight = 700;
  grow();
  assert.equal(away.scrollTop, 144);
});

test('a part that grows after the answer ended leaves the log on the words the visitor reads', () => {
  const log = box(400, 200);
  const { draw } = conversation(log);
  draw(chat(true));
  assert.equal(log.scrollTop, 400);
  draw(chat(false));
  log.scrollHeight = 700;
  grow();
  assert.equal(log.scrollTop, 400);
});

test('an empty conversation stays at its top when a part grows', () => {
  const log = box(100, 200);
  const { draw } = conversation(log);
  draw(chat(false, 0));
  log.scrollHeight = 800;
  grow();
  assert.equal(log.scrollTop, 0);
});

test('the log stops following a growth once the conversation leaves', () => {
  const log = box(400, 200);
  const { draw, stop } = conversation(log);
  draw(chat(true));
  assert.equal(log.scrollTop, 400);
  stop();
  log.scrollHeight = 700;
  grow();
  assert.equal(log.scrollTop, 400);
});
