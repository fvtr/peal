# peal

type your name. it hangs there in solid bronze, and you can ring it.

![the name leo in bronze letters on wires. two are hit and bend in slow motion, sand gathers in lines on them, and the name is typed again and comes out glowing](docs/demo.webp)

**[fvtr.github.io/peal](https://fvtr.github.io/peal/)**

there are no recordings in it. the page works out how a piece of metal in exactly that shape vibrates, and plays the
answer. change the letter and the bell changes.

## what you can do

- hit a letter where you like. the middle, the tip and the side sound different
- drag across the name to run the hammer along it. space plays it as a tune. hold a finger on a letter to stop it
- pick bronze, steel, aluminium, silver, gold, lead, glass, ice, wood or chocolate
- make it as small as a key or as tall as a house
- slow it down and watch the metal bend
- pour sand on it. it collects where the metal stands still
- take it with you: a link, a WAV, a video

any script works. letters my fonts don't have come from yours, and so does their sound.

## is it real?

i rebuilt five letters as full 3D solids in other software (gmsh and scikit-fem) and compared the tones. bronze, chair
size. a semitone is 5.9 %.

| letter | lowest front tone, solid | peal | second, solid | peal | worst of 11 front tones | worst of 6 side tones |
|---|---|---|---|---|---|---|
| a | 321 Hz | 327 Hz | 673 Hz | 681 Hz | 4.2 % | 12.8 % |
| e | 444 Hz | 444 Hz | 787 Hz | 779 Hz | 3.2 % | 4.9 % |
| O | 467 Hz | 464 Hz | 545 Hz | 535 Hz | 3.4 % | 1.8 % |
| m | 149 Hz | 153 Hz | 164 Hz | 170 Hz | 3.7 % | 13.7 % |
| l | 705 Hz | 703 Hz | 923 Hz | 890 Hz | 4.6 % | 2.4 % |

the first run of that comparison was embarrassing. my lowest tones for an a and an m were twice too high, because the
grid glued together strokes that nearly touch. that's fixed, and there's a test for it.
the side tones are the weak spot. the lowest one of an a should be 241 Hz and comes out at 272.
all numbers are in [docs/compare-3d.json](docs/compare-3d.json), and
`uv run tools/compare-3d.py a e O m l` makes them again.

the solver also gets the textbook cases right: a free disc within 0.6 %, a square plate within 0.9 %, a bar within 2.5 %.

i haven't checked it against real metal. if you cast one of these letters and hit it, please send me the recording.

## how it works

![the letter a, the grid laid over it, four of its vibrations, and their sum as a sound wave](docs/how.jpg)

1. the browser draws the letter with the font. the page measures how far every point is from the edge and rounds it off
   into a solid
2. a grid goes over it. each square knows how stiff and how heavy its bit of metal is (finite elements, a Mindlin plate
   for the front and plane stress for the sides)
3. the page looks for the movements that keep their shape while they swing, each with its own pitch. it keeps the lowest
   31 to 118, more for bigger pieces (nested dissection, a sparse LDLᵀ factorisation, block Lanczos, no libraries)
4. for each one it adds up how much air the surface pushes towards your ears, and how fast the energy runs out
5. a hit wakes each movement by as much as the metal moves where you hit. an audio worklet adds up the dying sine waves

the same outline and thickness go into the picture, a small ray marcher in WebGL2.

## use the solver yourself

`js/modes.js` is one file with no dependencies. it runs in a browser and in node.

```js
import { solve, grid, hertz } from './js/modes.js';

// a steel plate shaped like a crescent moon, 30 cm across, 4 mm thick
const moon = (x, y) => Math.hypot(x - 0.15, y - 0.15) < 0.15 && Math.hypot(x - 0.21, y - 0.15) > 0.11;
const { modes } = solve({ ...grid(moon, { width: 0.3, cells: 24 }), thick: 0.004, nu: 0.29, count: 5 });

for (const m of modes) console.log(hertz(m.lambda, { E: 210e9, rho: 7850 }).toFixed(1), 'Hz');
```

## what it leaves out

- how long things ring is a rough number. the loss inside a metal changes several times over from one casting to the next.
  [where the numbers come from](docs/metals.md)
- a letter is 15 % of the type size thick, about a fifth of a capital's height. that's a lot for plate theory, see the table
- sound leaving the letter is a first-order estimate. the room is made up
- wood is the same in every direction here. real wood isn't
- letters don't make each other ring, and wires don't matter
- names are brought closer together in loudness than they would be, and the thud on small letters is turned down
- a house rings mostly below 200 Hz, where phones and laptops play next to nothing. the page says so and suggests headphones
- the movement you see is the real one, slowed down and hugely enlarged

## run it

no build step.

```sh
npm start                       # python's file server on port 8471
npm test                        # the solver and the sound, in node
npm i --no-save playwright && npx playwright install
BROWSER=webkit SIZE=phone node --test tests/page/*.test.js
```

`tools/demo.mjs` films the page frame by frame, `tools/measure.mjs` times it.

## credits

Cynthia Bruyns did this with letters at Berkeley, twenty years ago. she computed them, made the word SIGGRAPH out of real
metal, struck it, and [the tones were 7 to 10 % apart](https://phys.org/news/2005-10-music.html). the paper is
[Modal Synthesis for Arbitrarily Shaped Objects](https://doi.org/10.1162/comj.2006.30.3.22), Computer Music Journal
30(3), 2006. peal is that idea with your name in it.

for making music with computed strings, tubes and plates there is
[Modalys](https://forum.ircam.fr/projects/detail/modalys/), from IRCAM in Paris.

nested dissection is Alan George's. the small eigenvalue problem uses tred2 and tql2 from EISPACK, after
[JAMA](https://math.nist.gov/javanumerics/jama/), which is in the public domain. sand on ringing plates is Ernst
Chladni's, 1787.

fonts: [Caprasimo](https://fonts.google.com/specimen/Caprasimo), [Sonsie One](https://fonts.google.com/specimen/Sonsie+One),
[Averia Serif Libre](https://fonts.google.com/specimen/Averia+Serif+Libre),
[Dela Gothic One](https://fonts.google.com/specimen/Dela+Gothic+One),
[Pacifico](https://fonts.google.com/specimen/Pacifico) and [Rakkas](https://fonts.google.com/specimen/Rakkas), cut down
and renamed, under the SIL Open Font License. the licences are in `fonts/`.

## licence

MIT.
