// Public identities. Every reviewer has a pseudonymous on-chain account (the `author` address on
// reviews). From it we derive a stable pseudonym ("Teal Falcon 42") and avatar, so reviews can be
// told apart without revealing anything about the person. A chosen username replaces the pseudonym.

const ADJECTIVES = [
  "Teal", "Amber", "Coral", "Indigo", "Jade", "Saffron", "Slate", "Cedar", "Misty", "Sunny", "Quiet", "Brisk",
  "Golden", "Silver", "Ruby", "Olive", "Azure", "Copper", "Ivory", "Maple", "Lunar", "Solar", "Swift", "Calm",
  "Bright", "Gentle", "Bold", "Clever", "Rustic", "Velvet", "Frosty", "Breezy",
];
const NOUNS = [
  "Falcon", "Heron", "Otter", "Kestrel", "Lynx", "Panda", "Myna", "Koel", "Tiger", "Gecko", "Ibis", "Robin",
  "Banyan", "Lotus", "Comet", "Pebble", "River", "Monsoon", "Harbor", "Meadow", "Summit", "Willow", "Cobalt", "Ember",
  "Sparrow", "Bison", "Dolphin", "Peacock", "Crane", "Marten", "Oriole", "Mango",
];

/** FNV-1a: a small, stable string hash (not for security; just to spread addresses evenly). */
export function hash(text, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** "Teal Falcon 42" for an author address. */
export function pseudonym(address) {
  if (!address) return "Anonymous";
  const h = hash(address);
  return `${ADJECTIVES[h % ADJECTIVES.length]} ${NOUNS[(h >>> 8) % NOUNS.length]} ${10 + ((h >>> 16) % 90)}`;
}

/** What to show for an author: their username if they chose one, else the pseudonym. */
export const displayName = (address, username) => username || pseudonym(address);

// Avatar tiles: dark stone tones with a lighter tint, like the logo.
const PALETTES = [
  ["#122026", "#5fd0c2"], ["#1f3a44", "#8fe3d8"], ["#2b3a55", "#9fb8ff"], ["#3b2f4a", "#d0a8ff"],
  ["#24414a", "#ffd27a"], ["#3a3f2a", "#c9e27a"], ["#4a2f2f", "#ffab91"], ["#1e3d33", "#7fe0a8"],
];

/** A 5x5 mirrored pattern and colours for an address (same address, same avatar). */
export function avatarSpec(address) {
  const h = hash(address || "anonymous", 0x9747b28c);
  const [bg, fg] = PALETTES[h % PALETTES.length];
  let bits = hash(address || "anonymous", 0x1b873593) & 0x7fff; // 15 cells: 5 rows x 3 columns
  // Sparse patterns look broken: add cells (chosen from the address too) until at least 6 are set.
  for (let seed = 1; popcount(bits) < 6; seed++) bits |= 1 << (hash(address || "anonymous", seed) % 15);
  const cells = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 3; col++) {
      if ((bits >>> (row * 3 + col)) & 1) {
        cells.push([col, row]);
        if (col < 2) cells.push([4 - col, row]);
      }
    }
  }
  return { bg, fg, cells };
}

function popcount(n) {
  let count = 0;
  for (; n; n &= n - 1) count++;
  return count;
}
