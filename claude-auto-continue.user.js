// ==UserScript==
// @name         Claude Auto-Continue
// @namespace    http://tampermonkey.net/
// @version      1.7
// @description  Auto-clicks the Continue button on Claude.ai, and auto-types "continue" when ChatGPT asks for it
// @match        https://claude.ai/*
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @grant        none
// @updateURL    https://raw.githubusercontent.com/lunaticitizen/tampermonkey-scripts/main/claude-auto-continue.user.js
// @downloadURL  https://raw.githubusercontent.com/lunaticitizen/tampermonkey-scripts/main/claude-auto-continue.user.js
// ==/UserScript==

(function () {
  'use strict';

  const INTERVAL_MS = 1500;
  const host = location.hostname;

  /* ------------------------------------------------------------------
   * Claude.ai: click the "Continue" button
   * ------------------------------------------------------------------ */
  function claudeTick() {
    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      if (btn.innerText.trim() === 'Continue' && !btn.disabled) {
        console.log('[AutoContinue] Clicking Continue button');
        btn.click();
        break;
      }
    }
  }

  /* ------------------------------------------------------------------
   * ChatGPT: there is no button. The reply ends with a line such as
   * "Write continue to proceed." so we type "continue" and send it.
   * ------------------------------------------------------------------ */

  // Matches e.g. "Simply write continue.", "Write continue to proceed", "Type "continue" to continue",
  // "Reply continue to proceed", "Say continue to go on".
  const PROMPT_RE =
    /\b(write|type|say|reply(?:\s+with)?|send|enter|just\s+say)\s+["“'‘`*]*continue\b["”'’`*]*\s*(?:[.!。]|$|to\s+(?:proceed|continue|go\s+on|move\s+on|resume)|when\s+(?:you(?:'re|\s+are)\s+)?ready|if\s+you\s+(?:want|would\s+like)|and\s+I\b|for\s+the\s+next)/im;

  const REPLY_TEXT = 'continue';

  let lastLog = '';

  // Log a reason once (not every tick) so the console stays readable.
  function dbg(msg) {
    if (msg !== lastLog) {
      lastLog = msg;
      console.log('[AutoContinue] ' + msg);
    }
  }

  function isGenerating() {
    // New ChatGPT layout (Dec 2026): each turn has data-talvt-turn-state,
    // which is "complete" once the reply has finished.
    const states = document.querySelectorAll('[data-talvt-turn-state]');
    if (states.length) {
      const st = states[states.length - 1].getAttribute('data-talvt-turn-state');
      if (st && st !== 'complete') return true;
    }
    return !!document.querySelector(
      '[data-testid="stop-button"], button[aria-label="Stop streaming"], button[aria-label*="ストリーミング"], button[aria-label*="停止"]'
    );
  }

  const USER_SEL =
    '[data-content-search-unit-key$=":user"], [data-message-author-role="user"], [data-turn="user"]';
  const ASSISTANT_SEL =
    '[data-content-search-unit-key$=":assistant"], [data-chatgpt-assistant-response], [data-message-author-role="assistant"], [data-turn="assistant"]';

  // Returns the text of the latest reply, or null if the newest message is
  // the user's own. Works with the Dec 2026 layout and the older ones.
  function getLastReply() {
    const userEls = document.querySelectorAll(USER_SEL);
    const lastUser = userEls[userEls.length - 1] || null;
    const asstEls = [...document.querySelectorAll(ASSISTANT_SEL)];

    // Assistant blocks that come after the user's last message
    const after = asstEls.filter(
      (el) =>
        !lastUser ||
        (lastUser.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING &&
          !lastUser.contains(el))
    );
    // Drop blocks nested inside other matched blocks to avoid duplicate text
    const top = after.filter((el) => !after.some((o) => o !== el && o.contains(el)));

    if (top.length) {
      const text = top.map((el) => el.innerText || '').join('\n').replace(/\s+/g, ' ').trim();
      return text ? { text, userCount: userEls.length } : null;
    }
    if (asstEls.length) return null; // replies exist, but none after the user's message yet

    // Fallback for unknown layouts: text between the last user message and the composer
    const composer = getComposer();
    const form = composer && (composer.closest('form') || composer);
    if (!lastUser || !form) return null;
    const range = document.createRange();
    range.setStartAfter(lastUser);
    range.setEndBefore(form);
    const text = range.toString().replace(/\s+/g, ' ').trim();
    return text ? { text, userCount: userEls.length } : null;
  }

  function getComposer() {
    const cands = [
      ...document.querySelectorAll(
        '#prompt-textarea, div.ProseMirror[contenteditable="true"], div[contenteditable="true"][role="textbox"], textarea'
      ),
    ];
    // The new layout has a hidden 0x0 editor too; pick the visible one.
    return cands.find((c) => c.getBoundingClientRect().width > 0) || cands[0] || null;
  }

  function composerText(c) {
    if (!c) return '';
    return (c.tagName === 'TEXTAREA' ? c.value : c.innerText || '').trim();
  }

  function setComposerText(composer, text) {
    composer.focus();
    if (composer.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(composer, text);
      composer.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    // Select only the composer's contents (not the whole page), then insert.
    const range = document.createRange();
    range.selectNodeContents(composer);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    const ok = document.execCommand('insertText', false, text);
    if (!ok || composerText(composer) !== text) {
      // Fallback: synthetic paste/input event
      composer.textContent = text;
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
  }

  function sendMessage(composer) {
    const sendBtn =
      (composer.closest('form') && composer.closest('form').querySelector('button[type="submit"]')) ||
      document.querySelector('[data-testid="send-button"]') ||
      document.querySelector('#composer-submit-button') ||
      document.querySelector('button[aria-label="プロンプトを送信する"], button[aria-label*="送信"], button[aria-label="Send prompt"]');
    if (sendBtn && !sendBtn.disabled) {
      sendBtn.click();
      dbg('Clicked send button');
      return;
    }
    dbg('Send button not found/disabled - pressing Enter');
    const evt = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    composer.dispatchEvent(new KeyboardEvent('keydown', evt));
    composer.dispatchEvent(new KeyboardEvent('keypress', evt));
    composer.dispatchEvent(new KeyboardEvent('keyup', evt));
  }

  let lastHandledKey = null; // tail of the reply we already answered
  let sentAt = 0;
  let prevKey = '';

  function chatgptTick() {
    if (isGenerating()) return dbg('Waiting: reply still generating');

    const reply = getLastReply();
    if (!reply) return dbg('No reply text found after your last message');

    const tail = reply.text.slice(-800);
    if (!PROMPT_RE.test(tail)) {
      return dbg('Last reply has no "write continue" instruction. Tail: ' +
        JSON.stringify(reply.text.slice(-120)));
    }

    // Identify the reply by its tail text. A new reply has different text,
    // even if ChatGPT unloads older messages in long chats.
    const key = tail.slice(-400);
    if (key === lastHandledKey) {
      // Same reply we already answered. If our "continue" never got through
      // (still nothing new after 60 s), allow one retry.
      if (Date.now() - sentAt > 60000) {
        dbg('Previous "continue" seems not to have been sent - retrying');
        lastHandledKey = null;
      } else {
        return dbg('Already answered this reply - waiting for the next one');
      }
    }

    // Wait until the tail has been identical for two ticks (reply finished).
    if (key !== prevKey) {
      prevKey = key;
      return dbg('Instruction seen - waiting a moment for the reply to settle');
    }

    const composer = getComposer();
    if (!composer) return dbg('Composer (input box) not found');

    const current = composerText(composer);
    if (current && current !== REPLY_TEXT) return dbg('You are typing - not overwriting');

    lastHandledKey = key;
    sentAt = Date.now();
    dbg('Instruction found - typing "continue"');
    setComposerText(composer, REPLY_TEXT);
    setTimeout(() => sendMessage(composer), 500);
  }

  // Manual check: type acDebug() in the console on the ChatGPT tab.
  window.acDebug = function () {
    const r = getLastReply();
    const c = getComposer();
    const info = {
      version: '1.7',
      generating: isGenerating(),
      userMessagesFound: document.querySelectorAll(USER_SEL).length,
      replyTail: r ? r.text.slice(-200) : null,
      instructionMatched: r ? PROMPT_RE.test(r.text.slice(-800)) : false,
      alreadyAnswered: r ? r.text.slice(-800).slice(-400) === lastHandledKey : false,
      composerFound: !!c,
      composerText: composerText(c),
      sendButtonFound: !!((c && c.closest('form') && c.closest('form').querySelector('button[type="submit"]')) || document.querySelector('[data-testid="send-button"]')) + ' (appears only when the box has text)',
      lastLog: lastLog,
    };
    console.table(info);
    return info;
  };

  /* ------------------------------------------------------------------ */

  const tick = host === 'claude.ai' ? claudeTick : chatgptTick;
  console.log('[AutoContinue] v1.7 loaded on ' + host);
  setInterval(tick, INTERVAL_MS);
})();
