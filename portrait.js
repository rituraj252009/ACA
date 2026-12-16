// Settings for your portrait. All positions are fractions of the photo:
// x: 0 = left edge, 1 = right edge   y: 0 = top, 1 = bottom.
//
// Easiest way to fill these in: open index.html, choose your photo, press C and click
// your eyes and chin. The page prints the numbers for you to paste here.
// Press D any time to see these shapes drawn over your photo.
//
// Your photo itself is NOT stored here. `node tools/embed-photo.js my-photo.jpg`
// writes it to my-portrait.js, which .gitignore keeps out of the repo.
window.PORTRAIT_SETTINGS = {
  // Eye centres and sizes, used for blinking and eyes that follow the cursor.
  eyes: [
    { x: 0.522, y: 0.244, w: 0.098, h: 0.058 },
    { x: 0.758, y: 0.213, w: 0.104, h: 0.058 }
  ],
  // Rough face oval (centre and half-size).
  face: { x: 0.635, y: 0.310, w: 0.225, h: 0.320 },
  // Gentle breeze vector (minimal since portrait wears a hijab).
  wind: { x: 0.25, y: -0.05 },
  // Clothing / hijab drape areas so they breathe smoothly instead of blowing like hair.
  body: [
    [[0.34, 0.36], [1.0, 0.36], [1.0, 1.0], [0.34, 1.0]]
  ],
  hand: [],
  fingers: []
};

window.PORTRAIT_SRC = "";   // filled in by my-portrait.js (your photo stays on your computer)
