const fs = require('fs');

let content = fs.readFileSync('src/components/ServiceOrdersPage.jsx', 'utf8');

// Regex for common double-byte or triple-byte mojibake starting with Ã or â or ð
// For safety, regex replace any sequence of 2-4 bytes that represents UTF-8 decoded as latin1:
content = content.replace(/[\xC2\xC3][\x80-\xBF]/g, (match) => {
  try {
    return Buffer.from(match, 'latin1').toString('utf8');
  } catch (e) {
    return match;
  }
});

// Triple-byte UTF-8 mojibake (like â€”, â†’, etc.)
content = content.replace(/[\xE0-\xEF][\x80-\xBF]{2}/g, (match) => {
  try {
    return Buffer.from(match, 'latin1').toString('utf8');
  } catch (e) {
    return match;
  }
});

// Quadruple-byte UTF-8 mojibake (emojis like ðŸ’³, ðŸ›¡ï¸ , etc.)
content = content.replace(/[\xF0-\xF7][\x80-\xBF]{3}/g, (match) => {
  try {
    return Buffer.from(match, 'latin1').toString('utf8');
  } catch (e) {
    return match;
  }
});

// Let's check remaining occurrences of Ã
const remaining = [...content.matchAll(/Ã./g)].map(m => m[0]);
console.log('Remaining Ã sequences:', new Set(remaining));

fs.writeFileSync('src/components/ServiceOrdersPage.jsx', content, 'utf8');
console.log('Decoded successfully!');
