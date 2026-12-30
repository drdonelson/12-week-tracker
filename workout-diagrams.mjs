// Two 100 × 100 frames. Dark lines show support and posture, green shows motion.
export function diagram(id, alt) {
  function frame(end) {
    const pick = (a, b) => (end ? b : a);
    let head = '50 19',
      body = 'M50 30V60L36 90M50 60L64 90',
      move = '',
      prop = '';
    const sit = () => {
      head = '34 16';
      body = 'M34 27V56H66V84H80';
      prop = 'M15 61H51M28 61V92';
    };
    const kneel = () => {
      body = 'M50 30V60H76V90M50 60V90H22';
    };
    const back = () => {
      head = '14 70';
      body = 'M25 75H56L76 48L90 75';
      prop = 'M5 81H96';
    };
    const hinge = () => {
      head = pick('75 37', '48 15');
      body = pick('M66 44L33 60L53 72V91', 'M48 26V60L53 91');
      move = pick('M65 45V77', 'M48 30L56 59');
    };
    const squat = () => {
      head = pick('50 16', '50 36');
      body = pick('M50 27V60L57 90', 'M50 47L34 68L64 66L57 90');
      move = pick('M50 31L63 48V39', 'M50 49L63 63V51');
      prop = 'M45 93L72 96H45Z';
    };
    switch (id) {
      case 'spread':
      case 'piano':
      case 'arch':
      case 'tibia':
      case 'circle':
        head = '';
        body = 'M36 42Q33 90 50 90Q67 90 64 42Z';
        move = [-2, -1, 0, 1, 2]
          .map(
            (n, i) =>
              'M' +
              (50 + n * 7) +
              ' 39L' +
              (50 + n * pick(7, id === 'spread' ? 14 : 7)) +
              ' ' +
              (id === 'piano' && end && i > 0 ? 32 : 17 + Math.abs(n) * 2),
          )
          .join('');
        if (id === 'arch') move += pick('M50 78V48', 'M50 78Q29 58 50 55');
        if (['tibia', 'circle'].includes(id)) {
          prop = id === 'circle' ? 'M22 45A31 31 0 1 1 81 40L75 30M81 40L90 32' : 'M20 35Q50 2 80 35';
          body =
            '<g transform="rotate(' +
            pick(-18, 18) +
            ' 50 80)"><path d="' +
            body +
            '"/><path stroke="#188466" d="' +
            move +
            '"/></g>';
          move = '';
        }
        break;
      case 'calf':
      case 'soleus':
      case 'toe':
      case 'rock':
        head = '';
        body = id === 'soleus' ? 'M8 17H45' : 'M25 7L45 19';
        move = pick(
          'M45 19V80H81',
          id === 'toe' ? 'M45 19V80L81 57' : id === 'rock' ? 'M45 19L73 35L45 80H81' : 'M45 19V60L81 80',
        );
        prop = 'M12 85H93' + (id === 'rock' ? 'M81 10V85' : '');
        break;
      case 'recumbent':
        head = '15 25';
        body = 'M19 35L32 65M20 37L30 56H44';
        prop = 'M6 39L19 71H42M78 60A11 11 0 1 0 79 60';
        move = pick('M32 65L55 41L87 65M32 65L45 35L69 55', 'M32 65L47 39L69 55M32 65L58 52L87 65');
        break;
      case 'seated':
        sit();
        move = pick('M34 30L56 47L44 41', 'M34 30L49 47L37 41');
        break;
      case 'bike':
      case 'easy':
      case 'hard':
        head = '61 16';
        body = 'M54 25L29 54M54 25L64 44L86 39';
        prop = 'M16 58H38L62 76L86 39H76M62 76A12 12 0 1 0 61 76';
        move = pick('M29 54L62 49L72 68M29 54L43 76L52 85', 'M29 54L70 58L52 85M29 54L46 44L72 68');
        break;
      case 'breath':
        back();
        body = 'M25 75H56V40H90';
        prop = 'M61 45H95V80';
        move = pick('M28 70Q40 54 52 70', 'M28 70Q40 67 52 70');
        break;
      case 'bridge':
        back();
        body = pick(body, 'M25 75L58 49L76 48L90 75');
        move = 'M28 75H47';
        break;
      case 'four':
        back();
        move = pick('M56 75L61 43L82 52', 'M56 75L44 38L67 44');
        body = pick(body, 'M25 75H56L53 41L82 55');
        break;
      case 'floor':
        back();
        move = pick('M30 73H50V48', 'M30 73V29');
        break;
      case 'book':
        head = '48 18';
        body = 'M48 29V67L77 69L62 89M48 34H90';
        move = pick('M48 30H90', 'M48 30H6');
        prop = 'M11 25Q50 0 87 25';
        break;
      case 'hip':
      case 'lift':
        head = '50 14';
        body = 'M50 25V63M50 37L30 68M50 37L70 68';
        move = pick(
          'M50 63L25 80L5 67M50 63L74 70L67 92',
          id === 'lift' ? 'M50 63L25 80L5 44M50 63L74 70L67 92' : 'M50 63L75 80L95 67M50 63L26 70L33 92',
        );
        break;
      case 'cat':
        head = pick('84 35', '84 57');
        body = 'M25 46V79H9M73 46V79';
        move = pick('M25 46Q50 65 73 46', 'M25 46Q50 14 73 46');
        break;
      case 'bench':
      case 'lat':
        head = pick('50 20', '58 51');
        body = pick(
          'M46 31L34 59V89' + (id === 'bench' ? 'H10' : ''),
          'M50 55L26 60L34 89' + (id === 'bench' ? 'H10' : ''),
        );
        move = pick('M46 31L81 40', 'M50 55L81 40');
        prop = 'M72 45H96V92';
        break;
      case 'box':
      case 'deep':
      case 'stand':
        squat();
        if (id === 'box') prop += 'M7 73H42V92';
        break;
      case 'side':
        body = pick('M50 30V55L12 90M50 55L88 90', 'M33 43L29 68L12 66V90M29 68L88 90');
        head = pick(head, '33 32');
        move = pick('M50 36L65 51', 'M33 47L52 52');
        break;
      case 'split':
      case 'couch':
        kneel();
        head = pick('50 18', '50 28');
        body = pick('M50 29V58L23 89M50 58L69 68L78 89', 'M50 39V67L31 89H14M50 67H77V89');
        if (id === 'couch') {
          prop = 'M10 36V95';
          body = pick('M50 29L38 61L29 89L14 51M38 61H73V89', 'M50 39V67L29 89L14 51M50 67H77V89');
        }
        move = 'M50 42L65 58';
        break;
      case 'step':
        head = pick('36 35', '63 14');
        body = pick('M36 46V68L22 92M36 68L61 54V72', 'M63 25V51V72M63 51L36 65');
        prop = 'M50 77H90V97';
        break;
      case 'leg':
      case 'extension':
        sit();
        body = 'M34 27V56';
        move = pick('M34 56H66V84H80', id === 'leg' ? 'M34 56L87 32' : 'M34 56H66L90 47');
        if (id === 'leg') {
          move = pick('M34 56L52 27L72 48', move);
          prop += pick('M64 33L84 58', 'M78 18L95 45');
        }
        break;
      case 'rdl':
      case 'trap':
      case 'through':
        hinge();
        prop = id === 'through' ? pick('M4 85L65 77', 'M4 85L56 59') : pick('M52 78H78', 'M43 60H69');
        break;
      case 'row':
        hinge();
        head = '75 37';
        body = 'M66 44L33 60L53 72V91';
        prop = 'M18 76L74 49';
        move = pick('M65 45V80', 'M65 45L37 37L49 57');
        break;
      case 'incline':
        head = '27 32';
        body = 'M33 42L53 68H78V90';
        prop = 'M11 29L43 77H71';
        move = pick('M33 42L55 57V34', 'M33 42L43 7');
        break;
      case 'land':
      case 'cable':
        kneel();
        move = pick(
          id === 'land' ? 'M50 34L69 50L65 30' : 'M50 34H90',
          id === 'land' ? 'M50 34L84 8' : 'M50 34L32 52L62 46',
        );
        prop = id === 'land' ? pick('M65 30L96 91', 'M84 8L96 91') : pick('M90 34H98', 'M62 46L98 34');
        break;
      case 'down':
        sit();
        move = pick('M34 32L53 5', 'M34 32L46 51L54 30');
        prop = pick('M43 5H65', 'M44 30H66M54 30V3');
        break;
      case 'slide':
      case 'pec':
        prop = 'M83 5V94';
        move = pick('M50 36L79 47V27', id === 'slide' ? 'M50 36L79 24V5' : 'M61 36L79 47V27');
        if (id === 'pec' && end) {
          head = '61 19';
          body = 'M61 30L50 60L36 90M50 60L78 90';
        }
        break;
      case 'hang':
        head = pick('50 36', '50 42');
        body = pick('M50 47V69L36 92M50 69L65 92', 'M50 53V75L36 92M50 75L65 92');
        prop = 'M10 7H90';
        move = pick('M27 8L24 35L50 49L76 35L73 8', 'M27 8L50 54L73 8');
        break;
      case 'band':
        move = pick('M50 33L35 54L46 43H54L65 54L50 33', 'M50 33L35 54L12 43H88L65 54L50 33');
        break;
      case 'pullapart':
        move = pick('M50 33L36 45H64L50 33', 'M8 34H92');
        break;
      case 'raise':
      case 'car':
        move = pick('M50 34L65 70', id === 'raise' ? 'M50 34L90 37' : 'M50 34L78 8');
        prop = id === 'raise' ? pick('M65 70L15 90', 'M90 37L15 90') : 'M70 75Q110 35 77 6';
        break;
      case 'curl':
        move = pick('M50 34V58L67 78', 'M50 34V58L67 37');
        break;
      case 'pallof':
        move = pick('M50 34L67 52L60 38', 'M50 34H91');
        prop = pick('M4 55L60 38', 'M4 55L91 34');
        break;
      default:
        throw Error(id);
    }
    return `<g transform="translate(${end ? 110 : 0} 0)" stroke="#263d36" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"><path stroke="#89988d" stroke-width="3" d="${prop}"/>${head ? '<circle cx="' + head.split(' ')[0] + '" cy="' + head.split(' ')[1] + '" r="8"/>' : ''}${body.startsWith('<') ? body : '<path d="' + body + '"/>'}<path stroke="#138362" d="${move}"/></g>`;
  }
  return `<svg viewBox="0 0 210 115" role="img" aria-label="${alt}">${frame(false)}${frame(true)}<path stroke="#155343" fill="none" stroke-width="2" d="M97 50h15l-5 -5m5 5l-5 5"/><g fill="#155343" text-anchor="middle" font-size="10"><text x="50" y="111">START</text><text x="160" y="111">END</text></g></svg>`;
}
