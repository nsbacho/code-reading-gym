/** Each letter's width and its line, drawn on a grid six units tall. X comes first after M, L and H, so a letter can be moved sideways. */
const LETTERS: Record<string, [width: number, line: string]> = {
  A: [4, "M0 6.42V1L1 0H3L4 1V6.42M1.5 3.7H4"],
  C: [4, "M4 0H1L0 1V5L1 6H4"],
  D: [4, "M0 0H3L4 1V5L3 6H0Z"],
  E: [4, "M4 0H1L0 1V5L1 6H4M0 3H3.3"],
  G: [4, "M4 0H1L0 1V5L1 6H4V3H2.1"],
  I: [0, "M0 -.42V6.42"],
  M: [5, "M0 6.42V0L2.5 2.7L5 0V6.42"],
  N: [4, "M0 6.42V0L4 6V-.42"],
  O: [4, "M1 0H3L4 1V5L3 6H1L0 5V1Z"],
  R: [4, "M0 6.42V0H3L4 1V2.5L3 3.5H0M2.1 3.5L4 6.42"],
  Y: [4, "M0 -.42V2L1 3H3L4 2V-.42M2 3V6.42"],
};
const SPACE = 1.75;
const EDGE = 0.6; // Room for half the line's thickness.

function drawWord(word: string) {
  let x = 0;
  const line = [...word].map((letter) => {
    const [width, shape] = LETTERS[letter]!;
    const moved = shape.replace(/([MLH])([\d.]+)/g, (_, command, at) => `${command}${+(Number(at) + x).toFixed(2)}`);
    x += width + SPACE;
    return moved;
  }).join("");
  return { word, line, width: x - SPACE };
}
const WORDS = ["CODE", "READING", "GYM"].map(drawWord);

/** The app's name in letters that look cut into the metal. */
export function HomeTitle() {
  return (
    <h1>
      <span className="unseen">Code Reading Gym</span>
      {WORDS.map(({ word, line, width }) => (
        <svg key={word} aria-hidden="true" viewBox={`${-EDGE} ${-EDGE} ${width + 2 * EDGE} ${6 + 2 * EDGE}`}>
          <linearGradient id={`cut-${word}`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={width} y2="3">
            <stop offset="0" /><stop offset=".5" className="shine" /><stop offset="1" />
          </linearGradient>
          <path className="lip" d={line} transform="translate(0 .13)" />
          <path d={line} stroke={`url(#cut-${word})`} />
        </svg>
      ))}
    </h1>
  );
}
