// The text behind "is it real?". The table is written by hand from docs/compare-3d.json.
export const text = `
<p>Nobody cast anything, and nobody recorded anything. When you type a letter, the page works out how a solid piece of metal in exactly that shape would vibrate, and plays that.</p>
<p>A bell is a piece of metal with a few dozen ways to wobble that you can hear. Each has its own pitch and dies away at its own speed. Where you hit decides which ones you wake. For most shapes nobody knows the pitches until somebody does the sum, so your browser does it: a finite element model of every letter, solved while you type.</p>
<h3>How far off is it?</h3>
<p>I built five of the letters again as full 3D solids in other software and compared the tones, bronze, chair size. A semitone is 5.9%.</p>
<table>
<thead><tr><th>letter</th><th>lowest front tone, solid</th><th>here</th><th>worst of 11, front</th><th>worst of 6, side</th></tr></thead>
<tbody>
<tr><td>a</td><td>321 Hz</td><td>327 Hz</td><td>4.2%</td><td>12.8%</td></tr>
<tr><td>e</td><td>444 Hz</td><td>444 Hz</td><td>3.2%</td><td>4.9%</td></tr>
<tr><td>O</td><td>467 Hz</td><td>464 Hz</td><td>3.4%</td><td>1.8%</td></tr>
<tr><td>m</td><td>149 Hz</td><td>153 Hz</td><td>3.7%</td><td>13.7%</td></tr>
<tr><td>l</td><td>705 Hz</td><td>703 Hz</td><td>4.6%</td><td>2.4%</td></tr>
</tbody>
</table>
<p>The front is what you normally hit. The side tones of an a and an m are the weak spot, about two semitones too high: the lowest one of an a should be 241 Hz and comes out at 272. I haven't checked any of it against real metal.</p>
<h3>What's computed</h3>
<ul>
<li>Pitches and shapes of 22 to 84 front modes per piece, and the sideways ones. The picture and the sum use the same outline and the same thickness.</li>
<li>How loud each one is where you stand, and how much of its energy leaves as sound.</li>
<li>How long the hammer touches, from the stiffness of both. A bigger letter gets a bigger hammer that stays longer, so it sounds softer.</li>
<li>The sand. The more the metal under a grain moves, the further it hops.</li>
</ul>
<h3>What's roughly right</h3>
<ul>
<li>How long it rings. The heat lost inside a metal differs several times over between two castings of the same bronze.</li>
<li>Air slipping round the edges of a letter, which decides how weak the low tones are.</li>
<li>Wood. Real wood is stiffer along the grain. This one is the same in every direction.</li>
</ul>
<h3>What's made up</h3>
<ul>
<li>The room, and the hammer's softness.</li>
<li>Loudness. Names are brought closer together than they would be. Lead, wood and chocolate stay quieter because they stop almost at once. The thud of the hammer is held down on small letters.</li>
<li>The movement you see. It's the computed one, slowed down (about 120 times for a chair-size bronze a, more for smaller letters) and hugely enlarged. The real one is too small and too fast to see.</li>
<li>Thickness wanders by a percent or two, as in a real casting. It splits the twin tones of an O and makes them beat.</li>
</ul>
<h3>Who did it first</h3>
<p>Cynthia Bruyns did this with letters at Berkeley, twenty years ago. She computed them, made the word SIGGRAPH out of real metal, struck it, and the tones were 7 to 10% apart. This page is that idea with your name in it.</p>
<p>Code, tests and the comparison: <a href="https://github.com/fvtr/peal">github.com/fvtr/peal</a></p>`;
