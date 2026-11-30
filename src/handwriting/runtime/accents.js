(() => {
  'use strict';
  // Offsets relative to the middle of the letter, just above its top or
  // below its baseline. Each array is a separate pen stroke.
  const marks = {
    '\u0300': [[[-3,-5],[2,0]]], '\u0301': [[[-2,0],[4,-5]]],
    '\u0302': [[[-5,0],[0,-5],[5,0]]], '\u030c': [[[-5,-5],[0,0],[5,-5]]],
    '\u0303': [[[-6,-1],[-3,-3],[2,-1],[6,-3]]], '\u0304': [[[-5,-2],[5,-2]]],
    '\u0306': [[[-5,-4],[-3,-1],[0,0],[3,-1],[5,-4]]],
    '\u0308': [[[-4,-2],[-3.5,-3]],[[4,-2],[4.5,-3]]],
    '\u0307': [[[0,-2],[.5,-3]]], '\u030a': [[[0,-6],[3,-4],[2,-1],[-1,0],[-3,-2],[-2,-5],[0,-6]]],
    '\u0327': [[[0,0],[2,3],[-2,6],[-5,6]]], '\u0328': [[[0,0],[-3,4],[-2,6],[2,6]]],
  };
  function lookup(char, library) {
    const [letter, mark, extra] = char.normalize('NFD');
    if (!/^[a-z]$/i.test(letter) || !marks[mark] || extra) return null;
    const below = mark === '\u0327' || mark === '\u0328';
    const variants = library[letter].map(glyph => {
      const strokes = !below && (letter==='i' || letter==='j') ? glyph.strokes.slice(0,-1) : glyph.strokes.slice();
      const high = letter === letter.toUpperCase() || 'bdfhklt'.includes(letter);
      const y = below ? 1 : high ? -39 : -25;
      const x = glyph.w * (below ? .48 : .58);
      for (const stroke of marks[mark]) {
        strokes.push(stroke.map(([u,v],i)=>(i?'L':'M')+(x+u)+' '+(y+v)).join(' '));
      }
      return {...glyph, strokes};
    });
    return {key:letter,variants};
  }
  window.PocherkAccents = {lookup};
})();
