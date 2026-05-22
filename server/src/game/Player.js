import { sanitizeText } from './wordBank.js';

const AVATAR_COLORS = ['#ef4444', '#f59e0b', '#84cc16', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899'];

export class Player {
  constructor({ id, name, isHost = false }) {
    this.id = id;
    this.name = sanitizeText(name, 24) || 'Player';
    this.score = 0;
    this.isHost = isHost;
    this.ready = isHost;
    this.connected = true;
    this.joinedAt = Date.now();
    this.avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      score: this.score,
      isHost: this.isHost,
      ready: this.ready,
      connected: this.connected,
      avatarColor: this.avatarColor
    };
  }
}
