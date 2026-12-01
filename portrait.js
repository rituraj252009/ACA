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
    { x: 0.592, y: 0.087, w: 0.068, h: 0.052 },
    { x: 0.688, y: 0.088, w: 0.068, h: 0.052 }
  ],
  // Rough face oval (centre and half-size). Dark areas outside it are treated as hair.
  face: { x: 0.605, y: 0.145, w: 0.125, h: 0.195 },
  // Which way the wind blows the hair: x 1 = to the right, -1 = to the left; y -0.2 = slightly up.
  wind: { x: 1, y: -0.2 },
  // Non-hair dark areas (belt/skirt and background furniture) so they don't blow like hair.
  body: [
    [[0.40, 0.74], [0.86, 0.74], [0.90, 1.0], [0.40, 1.0]],
    [[0.0, 0.0], [0.41, 0.0], [0.41, 0.96], [0.0, 0.96]],
    [[0.75, 0.0], [1.0, 0.0], [1.0, 0.50], [0.75, 0.50]]
  ],
  // Peace-sign hand outline and fingers.
  hand: [[0.01, 0.52], [0.13, 0.33], [0.23, 0.44], [0.34, 0.58], [0.33, 0.70], [0.16, 0.70], [0.12, 0.59], [0.01, 0.56]],
  fingers: [
    [[0.22, 0.52], [0.18, 0.43], [0.14, 0.34]],
    [[0.19, 0.55], [0.10, 0.54], [0.02, 0.535]]
  ]
};

window.PORTRAIT_SRC = "";   // filled in by my-portrait.js (your photo stays on your computer)
