// Follows the answer down while it is written and the visitor stays at the bottom of the conversation, and lets them
// scroll up. Once the answer ended, the site's cards, the free answers left or the invitation come under it. The view
// then stays with the words the visitor reads, and moves only as far as the top of what came, so they see it is there.
// An empty conversation stays at its top, where its heading is. A part that grows on its own, such as the details of a
// call that waits, grows without the conversation rendering again. While the visitor still follows and the answer is
// being written, the log goes to its end with that growth, and a visitor who scrolled up stays where they left it.

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { ModuleChat } from './useModuleChat.ts';

// How close to the bottom, in pixels, the visitor counts as following the answer.
const FOLLOW_DISTANCE = 56;
// How much of what comes under an ended answer shows, in pixels.
const PEEK = 96;

// What the log needs to know to follow a growth that happens between renders.
interface FollowNow {
  busy: boolean;
  asked: number;
  toEnd: boolean;
  following: boolean;
}

// Moves the log so the end of the last answer keeps PEEK pixels under it, and never up.
function showEndOfAnswer(log: HTMLElement): void {
  const answer = [...log.querySelectorAll('.aic-turn:last-child > .aic-answer')].at(-1);
  if (!answer) {
    log.scrollTop = log.scrollHeight;
    return;
  }
  const below = answer.getBoundingClientRect().bottom + PEEK - log.getBoundingClientRect().bottom;
  if (below > 0) {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    log.scrollBy({ top: below, behavior: still ? 'auto' : 'smooth' });
  }
}

// Goes to the end of the conversation while the answer is written and the visitor follows. After the answer ended,
// the view stays with the words, so a later growth does not pull the log down.
function catchUp(log: HTMLElement, now: FollowNow): void {
  if (now.asked === 0 || !now.following || (!now.busy && !now.toEnd)) {
    return;
  }
  log.scrollTop = log.scrollHeight;
}

// The log's parts grow without resizing the log, and without the conversation rendering, as approval details do when
// their data arrives. Watching the parts, as the mark of a log that scrolls does, hears that growth.
function watchGrowth(log: HTMLElement, follow: () => void): () => void {
  const sizes = new ResizeObserver(follow);
  const observeParts = () => {
    sizes.disconnect();
    [log, ...log.children].forEach((box) => sizes.observe(box));
  };
  const parts = new MutationObserver(observeParts);
  parts.observe(log, { childList: true });
  observeParts();
  return () => {
    parts.disconnect();
    sizes.disconnect();
  };
}

export function useFollowAnswer(logRef: RefObject<HTMLDivElement | null>, chat: ModuleChat): () => void {
  const following = useRef(true);
  // Whether the next draw goes to the end of the conversation, as after a question or on a conversation taken back.
  const toEnd = useRef(true);
  const wasBusy = useRef(false);
  const { busy } = chat;
  const asked = chat.turns.length + (chat.pendingQuestion ? 1 : 0);
  // The growth arrives between renders, so the observer reads the latest answer and question from here. The layout
  // effect writes them before the browser delivers a resize, which comes before the paint.
  const live = useRef({ busy, asked });
  useLayoutEffect(() => {
    live.current = { busy, asked };
  });
  useEffect(() => {
    following.current = true;
    toEnd.current = true;
  }, [asked]);
  useEffect(() => {
    const log = logRef.current;
    const ended = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (!log || asked === 0 || !following.current) {
      return;
    }
    if (busy || toEnd.current) {
      log.scrollTop = log.scrollHeight;
    } else if (ended) {
      showEndOfAnswer(log);
    }
    toEnd.current = false;
  });
  useEffect(() => {
    const log = logRef.current;
    if (!log) {
      return undefined;
    }
    return watchGrowth(log, () => {
      const current = logRef.current;
      if (!current) {
        return;
      }
      catchUp(current, {
        busy: live.current.busy, asked: live.current.asked, toEnd: toEnd.current, following: following.current,
      });
    });
  }, [logRef]);
  return () => {
    const log = logRef.current;
    if (log) {
      following.current = log.scrollHeight - log.scrollTop - log.clientHeight < FOLLOW_DISTANCE;
    }
  };
}
