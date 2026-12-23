import { randomUUID } from 'node:crypto';

/**
 * What the canvas wants to tell the agent, oldest first, in memory. A message
 * leaves only when its id is confirmed, so an answer that got lost or cut short
 * can be read again. Ids are random: one from an earlier server drops nothing.
 */
export function createInbox() {
  const messages = [];
  return {
    // The engine's delivery callback: plain text, or text and image parts.
    deliver(message) {
      const content = typeof message === 'string' ? [{ type: 'text', text: message }] : message;
      messages.push({ id: randomUUID().slice(0, 8), content, repeated: false });
      return { queued: true };
    },
    read(confirm) {
      if (messages.length && messages[0].id === confirm) messages.shift();
      if (!messages.length) return null;
      const message = { ...messages[0], left: messages.length - 1 };
      messages[0].repeated = true;
      return message;
    },
  };
}
