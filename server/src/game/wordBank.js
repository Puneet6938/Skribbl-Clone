export const DEFAULT_WORDS = [
  'airplane',
  'alarm clock',
  'anchor',
  'apple',
  'astronaut',
  'backpack',
  'banana',
  'baseball',
  'basket',
  'beach',
  'bicycle',
  'birthday cake',
  'book',
  'bridge',
  'brush',
  'camera',
  'campfire',
  'castle',
  'cat',
  'chair',
  'cheese',
  'chess',
  'cloud',
  'coffee',
  'computer',
  'cookie',
  'crown',
  'diamond',
  'dinosaur',
  'dog',
  'donut',
  'dragon',
  'drum',
  'elephant',
  'envelope',
  'fire truck',
  'fish',
  'flower',
  'football',
  'forest',
  'fountain',
  'guitar',
  'hamburger',
  'hammer',
  'helicopter',
  'helmet',
  'hot air balloon',
  'ice cream',
  'island',
  'jacket',
  'jellyfish',
  'key',
  'kite',
  'ladder',
  'laptop',
  'leaf',
  'lemon',
  'lighthouse',
  'magnet',
  'microphone',
  'moon',
  'mountain',
  'mushroom',
  'notebook',
  'octopus',
  'painter',
  'pancake',
  'pencil',
  'penguin',
  'piano',
  'pizza',
  'planet',
  'pumpkin',
  'rainbow',
  'robot',
  'rocket',
  'sandwich',
  'scissors',
  'shark',
  'shoe',
  'skateboard',
  'snowman',
  'soccer ball',
  'spoon',
  'starfish',
  'strawberry',
  'submarine',
  'sunflower',
  'sunglasses',
  'sword',
  'table',
  'telescope',
  'television',
  'tent',
  'toothbrush',
  'traffic light',
  'train',
  'tree house',
  'trophy',
  'umbrella',
  'volcano',
  'wallet',
  'watermelon',
  'whale',
  'wheelbarrow',
  'wizard'
];

export function normalizeGuess(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeText(value, maxLength = 80) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function clampNumber(value, min, max, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, Math.round(numeric)));
}

export function pickWords(count, customWords = []) {
  const pool = [...new Set([...customWords, ...DEFAULT_WORDS].map((word) => sanitizeText(word, 32)).filter(Boolean))];
  const copy = [...pool];
  const selected = [];

  while (selected.length < count && copy.length) {
    const index = Math.floor(Math.random() * copy.length);
    selected.push(copy.splice(index, 1)[0]);
  }

  return selected;
}

export function buildHint(word, hintsRevealed, maxHints) {
  const source = String(word || '');
  const letterIndexes = [...source]
    .map((char, index) => ({ char, index }))
    .filter(({ char }) => /[a-z0-9]/i.test(char))
    .map(({ index }) => index);

  if (!source) return '';
  if (maxHints <= 0 || hintsRevealed <= 0) {
    return maskWord(source, new Set());
  }

  const revealCount = Math.min(letterIndexes.length, hintsRevealed);
  const visible = new Set();

  for (let i = 0; i < revealCount; i += 1) {
    const slot = Math.floor(((i + 1) * letterIndexes.length) / (maxHints + 1));
    visible.add(letterIndexes[Math.min(letterIndexes.length - 1, slot)]);
  }

  return maskWord(source, visible);
}

function maskWord(word, visibleIndexes) {
  return [...word]
    .map((char, index) => {
      if (char === ' ') return ' / ';
      if (!/[a-z0-9]/i.test(char)) return char;
      return visibleIndexes.has(index) ? char : '_';
    })
    .join(' ')
    .replace(/\s+\/\s+/g, ' / ');
}
