# what the letters are made of

E is stiffness, rho density, nu Poisson's ratio, eta the loss factor: the share of its energy a material turns into heat
per radian of vibration. Pitch depends on E and rho. How long it rings depends on eta and on how much sound leaves.

Pitch is the safe part: E and rho are known within a few percent. eta isn't. It changes several times over with alloy,
casting, temperature and even with how hard you hit, so ringing times are the right order and no better.

| | E (GPa) | rho (kg/m³) | nu | eta | where from |
|---|---|---|---|---|---|
| bell bronze | 100 | 8600 | 0.34 | 2.4e-4 | E, rho, nu: [C91300 bell metal](https://www.makeitfrom.com/material-properties/UNS-C91300-Alloy-A-Bell-Metal). eta: my pick inside the 1e-5 to 3e-3 that [AZoM](https://www.azom.com/properties.aspx?ArticleID=62) gives for bronzes |
| steel | 210 | 7850 | 0.29 | 2e-4 | textbook values, eta from [1] |
| aluminium | 70 | 2700 | 0.33 | 1.2e-4 | textbook values, eta from [1] |
| silver | 83 | 10490 | 0.37 | 4e-4 | textbook values, eta from [1] |
| gold | 79 | 19300 | 0.42 | 3e-4 | textbook values, eta from [1] |
| lead | 16 | 11340 | 0.44 | 2e-2 | textbook values, eta from [1] |
| glass | 70 | 2500 | 0.22 | 1e-3 | eta: 0.6 to 2e-3 in [1] |
| ice | 9.3 | 917 | 0.33 | 4e-3 | E: measured values run from 9.1 to 9.8. eta: a guess, I found no source |
| beech wood | 12 | 700 | 0.35 | 1e-2 | eta: oak is 1e-2 in [1]. Real wood is far softer across the grain; this one isn't |
| chocolate | 2 | 1300 | 0.43 | 3e-2 | E 1.3 to 2.3 and nu 0.42 to 0.45 for dark chocolate hit fast, Kumbár et al., as cited in [2]. eta: a guess, I found no source |

1. L. Cremer and M. Heckl, Structure-Borne Sound, Springer 1988, the table of loss factors. I know it from reprints in
   damping tables, not from the book itself. If you own the book, please check me.
2. [Finite element modeling of fracture in brittle foods](https://arxiv.org/pdf/2610.37124)

The rest: air is 1.2 kg/m³ at 343 m/s. The hammer head is 3 GPa, about nylon, and grows with the letter.
