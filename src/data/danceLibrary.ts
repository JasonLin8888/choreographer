// Groovy's dance library: choreographic devices, formations, dynamics, levels, hand vocabularies, moves, styles and
// traditions that the assistant choreographer suggests from and cites. Every entry was checked against the sources
// listed on it (each one opened while writing; see LIBRARY_SOURCES.md). Where the history is disputed or unknown, the
// entry says so instead of guessing. Ideas the assistant gives that are not in here are its own, not history.

export type LibraryTag =
  | "build"
  | "drop"
  | "peak"
  | "quiet"
  | "no-lyrics"
  | "steady"
  | "slows-down"
  | "speeds-up"
  | "song-change"
  | "intro"
  | "ending"
  | "ripple"
  | "formation-change"
  | "fast-moves"
  | "slow-moves"
  | "contrast"
  | "levels"
  | "floorwork"
  | "hands"
  | "lyric-image"
  | "water"
  | "flower"
  | "heart"
  | "wind"
  | "fire"
  | "wings"
  | "spin"
  | "star"
  | "partner"
  | "group"
  | "solo";

export type LibrarySource = { title: string; url: string; publisher?: string };

export type LibraryEntry = {
  id: string;
  name: string;
  otherNames?: string[];
  kind: "device" | "formation" | "dynamic" | "level" | "hands" | "move" | "tradition" | "style";
  /** 1–2 plain sentences: what it is. */
  summary: string;
  /** How a choreographer could use it, 1–3 sentences. */
  howTo: string;
  goodFor: LibraryTag[];
  /** History: where, when, who. */
  origin: string;
  /** Only when a known person or group originated or popularized it, with how certain that is. */
  creator?: string;
  culture?: string;
  /** A note when the form is ceremonial or should be credited carefully. */
  respect?: string;
  sources: LibrarySource[];
};

// Sources used by more than one entry.
const S = {
  danceSpiritStructure: {
    title: "How To Structure A Dance",
    url: "https://dancespirit.com/how-to-structure-a-dance/",
    publisher: "Dance Spirit",
  },
  ctGlossary: {
    title: "Glossary for Dance",
    url: "https://portal.ct.gov/-/media/SDE/Arts/Guide-to-K12-Program-Development-in-the-Arts/Dance-Glossary.pdf",
    publisher: "Connecticut State Department of Education",
  },
  aqa: {
    title: "GCSE Dance (8236) specification: Choreography",
    url: "https://www.aqa.org.uk/subjects/dance/gcse/dance-8236/specification/subject-content/choreography",
    publisher: "AQA",
  },
  ncasDevices: {
    title: "Dance glossary: Choreographic Devices",
    url: "https://www.nationalartsstandards.org/dance-glossary/choreographic-devices",
    publisher: "National Core Arts Standards",
  },
  ncasDynamics: {
    title: "Dance glossary: Dynamics",
    url: "https://www.nationalartsstandards.org/dance-glossary/dynamics",
    publisher: "National Core Arts Standards",
  },
  ncasTempo: {
    title: "Dance glossary: Tempo",
    url: "https://www.nationalartsstandards.org/dance-glossary/tempo",
    publisher: "National Core Arts Standards",
  },
  trinityLaban: {
    title: "Rudolf Laban",
    url: "https://trinitylaban.ac.uk/about-us/our-history/rudolf-laban",
    publisher: "Trinity Laban Conservatoire of Music and Dance",
  },
  lma: {
    title: "Laban movement analysis",
    url: "https://en.wikipedia.org/wiki/Laban_movement_analysis",
    publisher: "Wikipedia",
  },
  pittHumphrey: {
    title: "Chapter 2: The Solo Dancers (Doris Humphrey)",
    url: "https://sites.pitt.edu/~gillis/dance/doris.html",
    publisher: "University of Pittsburgh (online dance history tutorial)",
  },
  uwHumphrey: {
    title: "Doris Humphrey",
    url: "https://dance.washington.edu/people/doris-humphrey",
    publisher: "University of Washington Department of Dance",
  },
  waterStudy: {
    title: "Studying Water Study (Sheila Marion, Dance Research Journal 24:1, 1992)",
    url: "https://www.cambridge.org/core/journals/dance-research-journal/article/abs/studying-water-study/170DC5CD7C9A15BA51C0E2A4D82200D9",
    publisher: "Cambridge University Press / Congress on Research in Dance",
  },
  skelton: {
    title: "Handbook of Dance Stagecraft, Part III: Lighting (Tom Skelton, Dance Magazine, 1955)",
    url: "https://www.d.umn.edu/~mharvey/handbook5512.html",
    publisher: "University of Minnesota Duluth (reprint)",
  },
  inGoodShape: {
    title: "In Good Shape",
    url: "https://dance-teacher.com/in-good-shape/",
    publisher: "Dance Teacher",
  },
  stunningSpacing: {
    title: "Stunning Spacing",
    url: "https://dance-teacher.com/?p=97092",
    publisher: "Dance Teacher",
  },
  focus: {
    title: "No More Wandering Eyes: How to Help Students Develop a Strong Focus",
    url: "https://dance-teacher.com/no-more-wandering-eyes-how-to-help-students-develop-a-strong-focus/",
    publisher: "Dance Teacher",
  },
  musicality: {
    title: "What Is Dance Musicality?",
    url: "https://www.steezy.co/posts/what-is-dance-musicality",
    publisher: "STEEZY",
  },
  release: {
    title: "A Newbie's Guide to Release Technique",
    url: "https://dancespirit.com/understanding-release-technique/",
    publisher: "Dance Spirit",
  },
  redBullBreaking: {
    title: "History of breaking",
    url: "https://www.redbull.com/int-en/history-of-breaking",
    publisher: "Red Bull",
  },
  bronxBreakin: {
    title: "When The Bronx Moved: Breakin', 1979–1984",
    url: "https://bronxhistoricalsociety.org/dance/6",
    publisher: "The Bronx County Historical Society",
  },
  istdWaacking: {
    title: "The art of waacking",
    url: "https://istd.org/discover/news/the-art-of-waacking",
    publisher: "Imperial Society of Teachers of Dancing",
  },
  outHistoryNinja: {
    title: "Willi Ninja: Voguing Butch Queen",
    url: "https://www.outhistory.org/exhibits/show/tgi-bios/willi-ninja",
    publisher: "OutHistory",
  },
  gacNinja: {
    title: "Willi Ninja (Ballroom Throwbacks / Destination Tomorrow)",
    url: "https://artsandculture.google.com/story/willi-ninja/jwVBJuxqq11tBw",
    publisher: "Google Arts & Culture",
  },
  cityDanceTut: {
    title: "Where Did The Tutting Dance Originate? Who Invented It?",
    url: "https://citydance.org/where-did-the-tutting-dance-originate/",
    publisher: "CityDance",
  },
  fingerTutting: {
    title: "Finger-tutting",
    url: "https://en.wikipedia.org/wiki/Finger-tutting",
    publisher: "Wikipedia",
  },
  sahapediaMudra: {
    title: "Mudra: Various Aspects and Dimensions",
    url: "https://www.sahapedia.org/mudra-various-aspects-and-dimensions-0",
    publisher: "Sahapedia",
  },
  mudraList: {
    title: "List of mudras (dance)",
    url: "https://en.wikipedia.org/wiki/List_of_mudras_(dance)",
    publisher: "Wikipedia",
  },
  bharatanatyam: {
    title: "Bharatanatyam",
    url: "https://en.wikipedia.org/wiki/Bharatanatyam",
    publisher: "Wikipedia",
  },
  sahapediaKathak: {
    title: "Kathak: Aesthetics, History and Influences",
    url: "https://www.sahapedia.org/kathak-aesthetics-history-and-influences-0",
    publisher: "Sahapedia",
  },
  kathak: { title: "Kathak", url: "https://en.wikipedia.org/wiki/Kathak", publisher: "Wikipedia" },
  orchid: {
    title: "Orchid Flower Fingers",
    url: "https://journeys.dartmouth.edu/folklorearchive/2019/11/20/orchid-flower-fingers/",
    publisher: "Dartmouth Folklore Archive",
  },
  waterSleeves: {
    title: "Water Sleeves (Shui Xiu) as Non-Verbal Performance: Interaction between Costume and Body in Chinese Dance Drama",
    url: "https://ajaclibrary.wu.ac.th/index.php/ajac/article/view/5",
    publisher: "Asian Journal of Arts and Culture",
  },
  danceInChina: {
    title: "Dance in China",
    url: "https://en.wikipedia.org/wiki/Dance_in_China",
    publisher: "Wikipedia",
  },
  thaiHandbook: {
    title: "Thai Classical Dance (knowledge management handbook, 2017)",
    url: "https://cul.offpre.rmutp.ac.th/wp/wp-content/uploads/2017/10/05-HandBook-A5-Thaidance-a.pdf",
    publisher: "Rajamangala University of Technology Phra Nakhon",
  },
  khon: {
    title: "Khon, masked dance drama in Thailand",
    url: "https://ich.unesco.org/en/RL/khon-masked-dance-drama-in-thailand-01385",
    publisher: "UNESCO Intangible Cultural Heritage",
  },
  buchaechum: { title: "Buchaechum", url: "https://en.wikipedia.org/wiki/Buchaechum", publisher: "Wikipedia" },
  kimBaekBong: {
    title: "Kim Baek-bong",
    url: "https://en.wikipedia.org/wiki/Kim_Baek-bong",
    publisher: "Wikipedia",
  },
  kimObit: {
    title: "Renowned Korean Dance Pioneer Kim Baekbong Passes Away",
    url: "https://view.asiae.co.kr/en/article/2023041207454414739",
    publisher: "The Asia Business Daily",
  },
  thousandHands: {
    title: "The journey of a Thousand Hands",
    url: "https://www.globaltimes.cn/content/616397.shtml",
    publisher: "Global Times",
  },
  cdppat: {
    title: "Dream chaser: dancers and musicians redefining what it means to be disabled",
    url: "https://en.people.cn/n3/2021/0512/c90000-9849166.html",
    publisher: "People's Daily Online",
  },
  zhangJigang: {
    title: "Zhang Jigang",
    url: "https://en.wikipedia.org/wiki/Zhang_Jigang",
    publisher: "Wikipedia",
  },
  bonOdori: {
    title: "Japan's Bon Odori: Welcoming Ancestors' Spirits Home with Good, Plain Fun",
    url: "https://www.nippon.com/en/articles/-/16743",
    publisher: "Nippon.com",
  },
  saman: {
    title: "Saman dance",
    url: "https://ich.unesco.org/en/RL/saman-dance-00509",
    publisher: "UNESCO Intangible Cultural Heritage",
  },
  tinikling: { title: "Tinikling", url: "https://en.wikipedia.org/wiki/Tinikling", publisher: "Wikipedia" },
  tiniklingUsc: {
    title: "Tinikling (Filipino Folk Dance)",
    url: "https://folklore.usc.edu/tinikling-filipino-folk-dance/",
    publisher: "USC Digital Folklore Archives",
  },
  singkil: { title: "Singkil", url: "https://en.wikipedia.org/wiki/Singkil", publisher: "Wikipedia" },
  lionDance: {
    title: "A Deep Dive into the Northern Lions of Singapore's Chin Woo Athletic Association",
    url: "https://biblioasia.nlb.gov.sg/all-sections/northern-lions-of-singapore-s-chin-woo/",
    publisher: "BiblioAsia, National Library Board Singapore",
  },
  peacock: {
    title: "Yang Liping and Her Dance Soul of a Peacock",
    url: "https://en.chinaculture.org/library/2008-01/21/content_38279.htm",
    publisher: "ChinaCulture.org",
  },
  bollywood: {
    title: "'Bollywood Dance', it's a Beast of a Genre",
    url: "https://filmcompanion.in/features/indepth-stories/bollywood-dance-its-a-beast-of-a-genre",
    publisher: "Film Companion",
  },
  kpopCompanion: {
    title: "K-Pop Dance Music Video Choreography (Chuyun Oh), in The Cambridge Companion to K-Pop",
    url: "https://www.cambridge.org/core/product/identifier/9781108938075%23CN-BP-5/type/BOOK_PART",
    publisher: "Cambridge University Press",
  },
  kalgunmu: {
    title: "'Kalgunmu' lends K-pop sharp edge",
    url: "https://www.koreaherald.com/article/10385871",
    publisher: "The Korea Herald",
  },
  fingerHeartHuff: {
    title: "Everything You Never Knew You Needed To Know About South Korea's Finger Heart Trend",
    url: "https://www.huffpost.com/entry/finger-heart-south-korea-pyeongchang-olympics_n_5a7dc3a7e4b08dfc93037b3b",
    publisher: "HuffPost",
  },
  fingerHeartWiki: {
    title: "Finger heart",
    url: "https://en.wikipedia.org/wiki/Finger_heart",
    publisher: "Wikipedia",
  },
  kabaNbc: {
    title: "'Kobe Year': Kaba Modern Looks for Evolution in 24th Year",
    url: "https://www.nbcnews.com/news/asian-america/kobe-year-kaba-modern-looks-evolution-24th-year-n620771",
    publisher: "NBC News",
  },
  viceBelonging: {
    title: "How Hip-Hop Dance Groups Have Helped Asian Americans Find Belonging",
    url: "https://www.vice.com/en/article/how-hip-hop-dance-groups-have-helped-asian-americans-find-belonging",
    publisher: "VICE",
  },
  questCrew: { title: "Quest Crew", url: "https://en.wikipedia.org/wiki/Quest_Crew", publisher: "Wikipedia" },
  poreotics: { title: "Poreotics", url: "https://en.wikipedia.org/wiki/Poreotics", publisher: "Wikipedia" },
  keoneDanceSpirit: {
    title: "Keone and Mari Madrid on Their Groundbreaking New Projects",
    url: "https://dancespirit.com/keone-mari-madrid-beyond-babel/",
    publisher: "Dance Spirit",
  },
  keoneTheaterMania: {
    title: "Disney, Britney Spears, Romeo and Juliet, and Karate Kid: The Many Projects of Keone and Mari Madrid",
    url: "https://www.theatermania.com/new-york-city-theater/news/meet-keone-and-mari-madrid_92675.html",
    publisher: "TheaterMania",
  },
} satisfies Record<string, LibrarySource>;

export const library: LibraryEntry[] = [
  // ───────────────────────── Choreographic devices ─────────────────────────
  {
    id: "canon",
    name: "Canon (ripple)",
    otherNames: ["ripple", "wave", "cascade"],
    kind: "device",
    summary:
      "The same movement done by dancers or groups who start at different times, so it seems to travel through the group. A ripple is a fast canon, often one count or an 'and' apart.",
    howTo:
      "Put dancers in an order (left to right, front to back, or by group), pick a gap (one count, half a count) and a short move; each dancer starts one gap after the last. A strict canon keeps the move identical; you can also vary the entry points or repeat only part of the phrase.",
    goodFor: ["ripple", "build", "group", "formation-change", "contrast", "water"],
    origin:
      "Canon is named after the musical form of the same name, where voices sing the same melody starting at different times. It is a standard device in Western dance composition teaching. Doris Humphrey's Water Study (1928) is a well-known example: dancers rise and sink in canon, as though a wave passed over them and back.",
    sources: [S.ctGlossary, S.danceSpiritStructure, S.waterStudy],
  },
  {
    id: "unison",
    name: "Unison",
    otherNames: ["kalgunmu (K-pop 'knife-sharp' synchronized dance)"],
    kind: "device",
    summary: "Two or more dancers doing the same movement at the same time.",
    howTo:
      "Save full-group unison for moments you want to hit hard, like the chorus or the drop, so it feels powerful instead of plain. Breaking out of unison into parts, then snapping back, makes the return feel bigger.",
    goodFor: ["peak", "drop", "group", "steady"],
    origin:
      "Unison is one of the basic devices in dance composition; Doris Humphrey listed it with opposition and succession as core movement patterns. In K-pop, highly precise synchronized group dance is called kalgunmu (from the Korean words for 'knife' and 'group dance'); the Korea Herald credits boy groups Infinite and Teen Top, who debuted in 2010, with popularizing the term.",
    creator: "Kalgunmu as a term: popularized around Infinite and Teen Top (per the Korea Herald).",
    culture: "Universal; kalgunmu is the Korean K-pop name for it.",
    sources: [S.aqa, S.pittHumphrey, S.kalgunmu],
  },
  {
    id: "accumulation",
    name: "Accumulation",
    kind: "device",
    summary:
      "A phrase is built up by adding one move at a time and going back to the start each time: A, AB, ABC, ABCD.",
    howTo:
      "Teach-friendly and good for builds: each repeat of the music adds one more move, so the audience sees the phrase grow. It can also be done across dancers, with one more dancer joining each time.",
    goodFor: ["build", "group", "speeds-up"],
    origin:
      "A standard composition device in dance education. Dance Spirit describes it as movements and phrases building up while the choreography keeps returning to the beginning.",
    sources: [S.danceSpiritStructure, S.aqa],
  },
  {
    id: "retrograde",
    name: "Retrograde",
    kind: "device",
    summary: "A phrase performed backward, in reverse order of moves, like rewinding a video.",
    howTo:
      "Run a phrase forward, then rewind it (ABCDCBA) to end where you started; it is a clean way to get back into a formation. It also reads as 'undoing' or memory when the lyrics look back in time.",
    goodFor: ["contrast", "formation-change", "ending"],
    origin: "A standard device in dance composition, listed in U.S. and U.K. dance education glossaries.",
    sources: [S.danceSpiritStructure, S.ctGlossary, S.ncasDevices],
  },
  {
    id: "call-and-response",
    name: "Call and response",
    kind: "device",
    summary: "One dancer or group does a move, and another group answers it, in turn.",
    howTo:
      "Use it when the music itself trades back and forth (a vocal line and an answer, or two instruments). Split the stage into two groups, or a soloist and the rest, and let them answer each other every 2 or 4 counts.",
    goodFor: ["contrast", "group", "partner", "solo"],
    origin:
      "A structure shared with music and listed among standard choreographic devices in dance education. Dance Spirit describes it as one group performing and another answering in turn.",
    sources: [S.danceSpiritStructure, S.ctGlossary],
  },
  {
    id: "mirroring",
    name: "Mirroring",
    kind: "device",
    summary: "Dancers reflect each other's movements as if one were the other's mirror image.",
    howTo:
      "Pair dancers facing each other or split the stage left and right so each side moves as the other's reflection. It works well for duets and for symmetrical formations.",
    goodFor: ["partner", "contrast", "group"],
    origin: "A standard relationship device in dance composition (for example in the U.K. GCSE Dance syllabus).",
    sources: [S.aqa],
  },
  {
    id: "counterpoint",
    name: "Counterpoint and contrast (several parts at once)",
    otherNames: ["complement and contrast", "layered parts"],
    kind: "device",
    summary:
      "Different dancers do different choreography at the same time, either complementing each other or in sharp contrast.",
    howTo:
      "Give one group the main move while a smaller group or a soloist does something different in the same 8-count: low while others are high, still while others move, slow while others hit. This is the heart of Groovy's 'parts' feature.",
    goodFor: ["contrast", "group", "solo", "levels", "peak"],
    origin:
      "Listed in the U.K. GCSE Dance syllabus as relationship devices ('complement and contrast', 'counterpoint') alongside 'manipulation of number'. Dance Teacher advises splitting large groups (20 or more) into smaller sections that each get their own shapes.",
    sources: [S.aqa, S.inGoodShape],
  },
  {
    id: "ground-bass",
    name: "Ground bass",
    kind: "device",
    summary: "One simple theme repeats steadily underneath while other dancers do more varied movement on top.",
    howTo:
      "Give most of the group a simple repeating groove (a step-touch, a sway, a pulse) while a few dancers do the detailed choreography in front. Easy for newer dancers, and it still looks layered.",
    goodFor: ["steady", "group", "solo", "contrast"],
    origin: "Named after the musical form where a bass line repeats under changing music; Dance Spirit lists it among choreographic forms.",
    sources: [S.danceSpiritStructure],
  },
  {
    id: "grouping",
    name: "Groupings: solo, duet, small group, ensemble",
    otherNames: ["manipulation of number"],
    kind: "device",
    summary: "Changing how many dancers move at once, from one soloist to the full ensemble.",
    howTo:
      "Pull a soloist or duet out for a quiet verse, grow to small groups in the pre-chorus, and bring everyone in for the chorus. Place your strongest dancers front and center for leaps and turns so the group can follow them.",
    goodFor: ["solo", "partner", "group", "build", "quiet"],
    origin:
      "'Manipulation of number' is a named device in U.K. dance composition teaching. Doris Humphrey is credited with pioneering full use of the ensemble, rather than the solo figure, in concert dance.",
    sources: [S.aqa, S.pittHumphrey, S.inGoodShape],
  },
  {
    id: "lead-follow",
    name: "Lead and follow, action and reaction",
    kind: "device",
    summary: "One dancer starts a move and others follow, or one dancer's action causes another's reaction (a push, a pull, a fall).",
    howTo:
      "Have one dancer 'send' energy across the group with a gesture and others react in turn; it reads as a story beat. Works well with a ripple started by a leader.",
    goodFor: ["ripple", "partner", "group"],
    origin: "Listed among relationship devices in the U.K. GCSE Dance syllabus.",
    sources: [S.aqa],
  },
  {
    id: "motif",
    name: "Motif and development",
    otherNames: ["theme and variation"],
    kind: "device",
    summary: "A short signature move (the motif) that comes back through the piece, changed each time.",
    howTo:
      "Pick one move tied to the song's main idea, then bring it back bigger, smaller, faster, on the floor, or facing a new way. Audiences remember the dance through it.",
    goodFor: ["intro", "ending", "song-change"],
    origin:
      "A core device in dance composition teaching; Dance Spirit describes 'theme and variation' as a theme repeated with changes while staying recognizable.",
    sources: [S.aqa, S.danceSpiritStructure],
  },
  {
    id: "stillness",
    name: "Stillness and freezes",
    kind: "device",
    summary: "Holding a shape with no movement, for a count or a whole phrase.",
    howTo:
      "Freeze on a musical stop or a held note, or keep most of the group still while one part moves. A sudden freeze after fast movement is one of the strongest contrasts you have.",
    goodFor: ["quiet", "drop", "contrast", "ending"],
    origin:
      "Doris Humphrey named 'rest' as one of three movement characteristics, alongside sharp accent and sustained flow. In breaking, the freeze (a held pose, often balanced on the hands) is one of the style's core elements.",
    sources: [S.pittHumphrey, S.ctGlossary, S.redBullBreaking],
  },
  {
    id: "focus",
    name: "Focus and gaze",
    kind: "device",
    summary: "Where dancers look. The eyes direct the audience's attention and carry emotion.",
    howTo:
      "Have the whole group look at a soloist to hand her the spotlight, or snap every head to the audience on a hit. Plan focus in rehearsal, not just at dress rehearsal.",
    goodFor: ["solo", "peak", "contrast"],
    origin:
      "A performance skill taught across forms. Dance Teacher quotes bharatanatyam teacher Ranee Ramaswamy: when someone uses their eyes well, you feel they are dancing for you.",
    sources: [S.focus],
  },

  // ───────────────────────── Dynamics and time ─────────────────────────
  {
    id: "laban-efforts",
    name: "Laban's eight effort actions",
    otherNames: ["float", "punch", "glide", "slash", "dab", "wring", "flick", "press"],
    kind: "dynamic",
    summary:
      "A way to describe movement quality by combining space (direct or indirect), weight (strong or light) and time (sudden or sustained) into eight actions.",
    howTo:
      "Pick an effort for each section: float (indirect, light, sustained) for dreamy parts, punch (direct, strong, sudden) for hits, glide (direct, light, sustained) for smooth travel, slash (indirect, strong, sudden), dab (direct, light, sudden), wring (indirect, strong, sustained), flick (indirect, light, sudden), press (direct, strong, sustained). Changing effort on the same move instantly changes its texture.",
    goodFor: ["contrast", "slow-moves", "fast-moves", "wind", "fire", "water"],
    origin:
      "Developed by Rudolf Laban (1879–1958), a dancer, choreographer and theorist who worked in Germany and later England, where he founded the Art of Movement Studio in Manchester in 1946. Effort is part of Laban Movement Analysis, later extended by Lisa Ullmann, Irmgard Bartenieff, Warren Lamb and others.",
    creator: "Rudolf Laban (certain).",
    sources: [S.lma, S.trinityLaban, S.ctGlossary],
  },
  {
    id: "sharp-smooth",
    name: "Textures: sharp vs smooth",
    otherNames: ["staccato and legato", "hits and flow"],
    kind: "dynamic",
    summary: "Matching how a move feels to the sound: quick, sharp moves for a snare; round, smooth moves for a long bass or strings.",
    howTo:
      "Listen for layers (drums, bass, synths, vocals) and give each a texture. Switching from smooth to sharp mid-phrase, or giving one part sharp moves while another stays smooth, adds texture without new steps.",
    goodFor: ["contrast", "fast-moves", "slow-moves", "drop"],
    origin:
      "Common teaching in street and commercial dance musicality. STEEZY describes textures as staccato (sharp and direct) or legato (smooth and flowing). U.S. arts standards define dynamics as the qualities that give movement expression, such as sustained, quick, light or strong.",
    sources: [S.musicality, S.ncasDynamics],
  },
  {
    id: "hits",
    name: "Hits and accents",
    kind: "dynamic",
    summary: "Landing a sharp, clear movement exactly on a strong sound, like a snare, a bass drop or a word.",
    howTo:
      "Mark the 2-3 biggest sounds in a section and give each a hit; don't hit everything or nothing stands out. Accents on an off-beat (the 'and') feel surprising and playful.",
    goodFor: ["drop", "peak", "fast-moves"],
    origin:
      "A basic musicality skill. STEEZY explains how dancers use the 8-count and repeating drum patterns (for example bass on odd counts, snare on even) to place accents.",
    sources: [S.musicality],
  },
  {
    id: "tempo-change",
    name: "Tempo changes: half-time and double-time",
    otherNames: ["acceleration and deceleration"],
    kind: "dynamic",
    summary:
      "Dancing slower than the beat (half-time, one move every two counts) or faster (double-time, moves on every 'and'), even when the music's tempo stays the same.",
    howTo:
      "Go half-time when the song opens up or drops out for a sustained, powerful feel; go double-time when the drums get busy. Giving one group half-time while another dances double-time over the same 8-count is a strong layered effect.",
    goodFor: ["slows-down", "speeds-up", "contrast", "fast-moves", "slow-moves"],
    origin:
      "A general practice in choreography rather than one creator's idea. U.K. dance syllabi list fast/slow and acceleration/deceleration as dynamic content; U.S. arts standards define tempo as the speed of the underlying pulse.",
    sources: [S.aqa, S.ncasTempo, S.musicality],
  },
  {
    id: "fall-recovery",
    name: "Fall and recovery, suspension",
    kind: "dynamic",
    summary: "Letting the body give in to gravity, then recovering, with a breath-like hang (suspension) at the top.",
    howTo:
      "Use for lyrical, emotional moments: tilt off balance, catch, rebound, and hang for a beat at the top of the rise. It pairs naturally with slower, breathy music.",
    goodFor: ["slow-moves", "quiet", "levels", "slows-down"],
    origin:
      "Developed by Doris Humphrey (1895–1958), an American modern dance pioneer, with Charles Weidman. She called the movement between falling and recovering 'the arc between two deaths' and placed its peak in the suspension. Her book The Art of Making Dances was published just after her death.",
    creator: "Doris Humphrey (certain).",
    sources: [S.pittHumphrey, S.uwHumphrey, S.release],
  },

  // ───────────────────────── Levels and floorwork ─────────────────────────
  {
    id: "levels",
    name: "Levels: high, middle, low",
    kind: "level",
    summary: "How high a dancer is from the floor: low (kneeling, lying), middle (standing), high (jumping, lifts).",
    howTo:
      "If a section feels too high, drop one part to a kneel or the floor while others stay standing, or travel through all three levels in one 8-count. Splitting levels across front and back rows also helps everyone be seen.",
    goodFor: ["levels", "floorwork", "contrast", "group"],
    origin: "A basic element of dance taught in U.S. and U.K. dance education.",
    sources: [S.ctGlossary, S.aqa],
  },
  {
    id: "contemporary-floorwork",
    name: "Contemporary floorwork and release",
    otherNames: ["release technique"],
    kind: "level",
    summary: "Moving into, along and out of the floor with ease, using breath and the weight of the body instead of muscle force.",
    howTo:
      "Slide or roll down to the floor through a hip or shoulder, travel low, then spiral back up. Teach it on mats and keep it simple for newer dancers; softness and breath matter more than tricks.",
    goodFor: ["floorwork", "levels", "slow-moves", "quiet"],
    origin:
      "Release-based dance grew out of American modern and postmodern dance. Joan Skinner, who had danced for Martha Graham and Merce Cunningham, developed Skinner Releasing Technique in the early 1960s; Mary Fulkerson and others developed related approaches, and Trisha Brown's dancing is often called release-based, though she rejected the label.",
    creator: "Joan Skinner (Skinner Releasing Technique); Mary Fulkerson (release technique). Not one inventor.",
    sources: [S.release],
  },
  {
    id: "breaking-footwork",
    name: "Breaking footwork (downrock, six-step)",
    otherNames: ["downrock", "six-step", "toprock"],
    kind: "level",
    summary: "Fast footwork on the floor with the hands supporting the body; the six-step is the classic circle of steps around the hands.",
    howTo:
      "Drop into footwork on a high-energy drum break for a burst of floor energy, then pop up for a hit. Pair it with toprock (standing steps) to get down and back up.",
    goodFor: ["floorwork", "levels", "fast-moves", "solo", "peak"],
    origin:
      "Breaking began in the Bronx, New York, in the early 1970s, developed by Black and Latino youth dancing to the extended breaks DJ Kool Herc played at parties. It was standardized in the late 1970s and early 1980s by crews such as Rock Steady Crew and the Dynamic Rockers, and was an Olympic event in 2024.",
    culture: "Hip-hop culture, Bronx, New York (Black and Latino communities).",
    respect:
      "Breaking is a living culture with named pioneers. Credit it as hip-hop and Bronx-born, and if you use it, learn from breakers rather than just copying a move.",
    sources: [S.redBullBreaking, S.bronxBreakin],
  },
  {
    id: "breaking-freezes",
    name: "Breaking freezes",
    otherNames: ["baby freeze", "chair freeze"],
    kind: "level",
    summary: "A held pose, often balanced on the hands, head or elbow, that ends a run of footwork or power moves.",
    howTo:
      "Land a freeze exactly on a musical stop. Even a simple low pose held by the whole group on the last count reads as a strong ending.",
    goodFor: ["floorwork", "drop", "ending", "levels"],
    origin:
      "One of breaking's core elements (with toprock, downrock and power moves), from the Bronx in the 1970s; the Bronx County Historical Society notes the athletic moves and freezes of the 1979–1984 era.",
    culture: "Hip-hop culture, Bronx, New York.",
    respect: "Credit breaking's Bronx origins; harder freezes need proper training to be safe.",
    sources: [S.redBullBreaking, S.bronxBreakin],
  },

  // ───────────────────────── Formations and staging ─────────────────────────
  {
    id: "staggered-lines",
    name: "Staggered lines (window formation)",
    otherNames: ["window", "checkerboard"],
    kind: "formation",
    summary: "Two or more lines where each dancer stands in the gap of the row in front, so everyone can be seen.",
    howTo:
      "The everyday base formation for a group. Keep lines straight and gaps even; for a surprise, hide a row behind the front row and send it through the center on a musical accent.",
    goodFor: ["group", "steady", "formation-change"],
    origin:
      "A long-standing default in group and competition dance; Dance Teacher calls triangles and staggered lines 'faithful standbys' and suggests varying them with levels and shapes.",
    sources: [S.inGoodShape, S.stunningSpacing],
  },
  {
    id: "triangle-v",
    name: "Triangle and V (wedge)",
    otherNames: ["wedge", "pyramid"],
    kind: "formation",
    summary: "A point dancer at the front with others fanning out behind, or the reverse, opening toward the audience.",
    howTo:
      "Put the soloist or lead at the point for a strong, focused look on a chorus or ending. Flipping a V to an inverted V is a quick, readable formation change.",
    goodFor: ["peak", "ending", "solo", "formation-change"],
    origin:
      "A standard group shape; Dance Teacher lists triangles among the most common formations in group dance. No single creator.",
    sources: [S.inGoodShape],
  },
  {
    id: "diagonal",
    name: "Diagonal",
    kind: "formation",
    summary: "Dancers in a line or path running from an upstage corner to the opposite downstage corner.",
    howTo:
      "Use a diagonal for travelling moves, leaps and turns, or for a canon running down the line. Two diagonals crossing make an X.",
    goodFor: ["ripple", "formation-change", "build", "fast-moves"],
    origin:
      "Stage diagonals have long been treated as strong paths. Lighting designer Tom Skelton (Dance Magazine, 1955) ranked the two diagonals right after the center path and noted José Limón's special emphasis on them.",
    sources: [S.skelton, S.stunningSpacing],
  },
  {
    id: "circle",
    name: "Circle",
    kind: "formation",
    summary: "Dancers spaced evenly around a ring, facing in, out, or travelling around it.",
    howTo:
      "Circles feel communal and work for folk-inspired or celebratory moments, or for a ripple running around the ring. Dancers keep spacing by following the person in front of them; tape marks help.",
    goodFor: ["group", "ripple", "formation-change", "no-lyrics"],
    origin:
      "One of the oldest group dance shapes, found in many folk traditions (for example Japanese bon odori). Rehearsal tips here come from Dance Teacher.",
    sources: [S.stunningSpacing],
  },
  {
    id: "clusters",
    name: "Clusters and spacing",
    kind: "formation",
    summary: "Tight groups of dancers close together, versus wide spacing across the stage.",
    howTo:
      "Detailed, intricate choreography (hands, tutting) looks best in close clusters; big, travelling moves need wide spacing. Splitting into two or three clusters is an easy way to stage different parts at once.",
    goodFor: ["hands", "group", "contrast", "formation-change"],
    origin: "Common staging advice; Dance Teacher notes tight choreography looks best in close groupings and bigger moves need more space.",
    sources: [S.inGoodShape],
  },
  {
    id: "center-path",
    name: "Center path and stage strength",
    otherNames: ["downstage center", "upstage", "planes"],
    kind: "formation",
    summary: "Some parts of the stage draw more attention: the center path (upstage center to downstage center) is the strongest, then the diagonals.",
    howTo:
      "Put your most important moment on the center path; walk a soloist from upstage to downstage center to build intensity. Use the side areas for secondary parts.",
    goodFor: ["solo", "peak", "build", "formation-change"],
    origin:
      "Tom Skelton's Handbook of Dance Stagecraft (Dance Magazine, 1955) divided the dance stage into twelve areas and ranked the center path first, noting that Doris Humphrey's works always emphasized it.",
    sources: [S.skelton],
  },
  {
    id: "depth-reveal",
    name: "Layers and center-out reveals",
    otherNames: ["hidden row", "foreground and background"],
    kind: "formation",
    summary: "Using front and back layers for depth, and hiding dancers behind others so they can appear on a beat.",
    howTo:
      "Stack dancers front to back, then split the front line open to reveal the dancer behind on a big accent. Layering front and back also lets two parts happen at once without crowding.",
    goodFor: ["drop", "peak", "intro", "formation-change"],
    origin:
      "Common staging practice. Dance Teacher suggests hiding a row behind the front row and moving it through the center on a musical accent, and notes layering creates depth.",
    sources: [S.inGoodShape],
  },
  {
    id: "single-file-illusion",
    name: "Single-file illusion (many arms)",
    otherNames: ["column", "Thousand-Hand line"],
    kind: "formation",
    summary: "Dancers stand one behind another so only the front dancer's body shows and everyone's arms fan out like one figure with many arms.",
    howTo:
      "Line dancers up tightly front to back, then have each person extend arms at a different angle or time (a ripple from back to front). Practice from the audience's view to keep bodies hidden.",
    goodFor: ["hands", "ripple", "group", "peak", "lyric-image"],
    origin:
      "Made famous by the Chinese dance Thousand-Hand Bodhisattva (see that entry), in which hearing-impaired dancers in gold stand behind one another in symmetry to form the many arms.",
    creator: "Zhang Jigang choreographed the famous version (certain).",
    culture: "Chinese, drawing on the Buddhist figure Guanyin.",
    respect: "If you quote the Thousand-Hand image directly, credit the piece and its dancers, and remember it depicts a Buddhist figure.",
    sources: [S.thousandHands, S.zhangJigang],
  },
  {
    id: "symmetry",
    name: "Symmetry and asymmetry",
    kind: "formation",
    summary: "Formations that match on both sides of the stage, versus uneven ones.",
    howTo:
      "Symmetry looks formal and strong (great for unison and mirroring); asymmetry feels alive and surprising. Moving from asymmetrical clusters into one symmetrical shape on the chorus is a satisfying change.",
    goodFor: ["formation-change", "contrast", "peak"],
    origin: "General staging advice; Dance Teacher recommends a variety of symmetrical and asymmetrical shapes.",
    sources: [S.inGoodShape],
  },

  // ───────────────────────── Hands and intricate movement ─────────────────────────
  {
    id: "tutting",
    name: "Tutting",
    otherNames: ["King Tut"],
    kind: "hands",
    summary: "A street dance style of sharp, angular arm and hand shapes, often at right angles, inspired by poses in ancient Egyptian art.",
    howTo:
      "Build boxes and right angles with the arms in rhythm, changing shape on each beat. Great for close clusters and for lyrics about structure, puzzles or machines.",
    goodFor: ["hands", "fast-moves", "steady"],
    origin:
      "Tutting grew up alongside popping in the 1970s and 1980s. Mark Benson ('King Boogaloo Tut') of the Electric Boogaloos is usually credited as one of the earliest performers, but who invented it is still debated. The name refers to King Tut (Tutankhamun).",
    creator: "Often credited to Mark Benson (King Boogaloo Tut), as one of the earliest; disputed.",
    culture: "U.S. street dance (popping and funk styles), California.",
    sources: [S.cityDanceTut, S.fingerTutting],
  },
  {
    id: "finger-tutting",
    name: "Finger tutting",
    kind: "hands",
    summary: "Tutting shrunk down to the fingers: fast, geometric shapes made with the fingers and hands.",
    howTo:
      "Use it for intricate hand moments on soft or detailed music, close to the face or chest, in a cluster facing the audience. Have dancers ripple the same finger sequence one after another.",
    goodFor: ["hands", "fast-moves", "ripple", "quiet"],
    origin:
      "Spread online from the late 2000s. Jay Gutierrez ('Jsmooth') and the San Francisco group Finger Circus helped popularize it, and Julian 'JayFunk' Daniels worked on the finger tutting in Marvel's Doctor Strange. Red Velvet's Irene and Seulgi used tutting choreography in 'Naughty' (2020).",
    creator: "No single inventor; popularized by Jsmooth, Finger Circus, JayFunk and others.",
    culture: "U.S. street dance, spread through online video.",
    sources: [S.fingerTutting, S.cityDanceTut],
  },
  {
    id: "waacking",
    name: "Waacking",
    otherNames: ["whacking", "punking"],
    kind: "hands",
    summary: "A dance of fast, sharp arm rotations and whips over and behind the head, mixed with poses and dramatic expression.",
    howTo:
      "Use waacking arms on disco, funk or high-energy pop, especially on fast hi-hat or strings, ending in a glamorous pose. It is about attitude and storytelling, not just arms.",
    goodFor: ["hands", "fast-moves", "peak", "solo"],
    origin:
      "Waacking (first called punking) emerged in the 1970s in Los Angeles clubs among LGBTQ+ Black and Latino dancers, drawing on posing, voguing, soul, jazz and Hollywood glamour. Tyrone 'The Bone' Proctor was pivotal in its development, and Jeffrey Daniel brought it to a wider audience on Soul Train.",
    creator: "Pioneers include Tyrone Proctor and Jeffrey Daniel (per ISTD); a community creation, not one inventor.",
    culture: "1970s Los Angeles queer club culture (Black and Latino LGBTQ+ communities).",
    respect:
      "Waacking began as self-expression for queer communities of color. Credit those roots, not just the look; 'punk' was originally a slur the community reclaimed.",
    sources: [S.istdWaacking],
  },
  {
    id: "vogue-hands",
    name: "Voguing and vogue hands",
    kind: "hands",
    summary: "A ballroom dance style of sharp, angular lines and model-like poses; hand performance tells a story with the hands and arms.",
    howTo:
      "Frame the face with crisp hand shapes and angular arm lines on a strong beat, ending in a pose. Works for confident, fierce or glamorous lyrics.",
    goodFor: ["hands", "peak", "solo", "fast-moves"],
    origin:
      "Voguing grew out of New York's Black and Latino LGBTQ+ ballroom scene. Willi Ninja (1961–2006), called the 'Godfather of Voguing', founded the House of Ninja in 1982, added swift angular movements, taught the style worldwide, and appeared in the 1990 documentary Paris Is Burning. He did not invent voguing; OutHistory credits its creation to Paris DuPree.",
    creator: "Willi Ninja reshaped and popularized it (certain); its invention is credited to others.",
    culture: "New York ballroom culture (Black and Latino LGBTQ+ communities).",
    respect: "Ballroom is a living community; credit it and its houses, and avoid using it as a joke or costume.",
    sources: [S.outHistoryNinja, S.gacNinja],
  },
  {
    id: "lotus-hastas",
    name: "Lotus hand gestures (alapadma, padmakosha)",
    otherNames: ["alapadma", "padmakosha", "padma"],
    kind: "hands",
    summary:
      "Bharatanatyam and other Indian classical hand gestures: padmakosha is the lotus bud (fingers apart, bent toward the palm) and alapadma is the lotus in full bloom (fingers spread and curving open).",
    howTo:
      "For a flower or blooming lyric, start hands in padmakosha (bud) and slowly open into alapadma (bloom). Alapadma is also used for the full moon and a mirror.",
    goodFor: ["hands", "flower", "lyric-image", "slow-moves", "star"],
    origin:
      "Hand gestures (hastas or mudras) are the 'language' of Indian classical dance. The Natyashastra (attributed to Bharata Muni) and the Abhinaya Darpana (attributed to Nandikeshvara) codify them; the Abhinaya Darpana describes 28 single-hand gestures, including padmakosha and alapadma.",
    culture: "Indian classical dance (Bharatanatyam, Odissi, Kuchipudi and others).",
    respect:
      "Hastas carry specific meanings within a sacred and classical tradition. Use them as a credited accent, ideally checked with someone trained in the form.",
    sources: [S.sahapediaMudra, S.mudraList],
  },
  {
    id: "nature-hastas",
    name: "Hand gestures for nature images (pataka, hamsapaksha, chandrakala and more)",
    otherNames: ["pataka", "hamsapaksha", "hamsasya", "chandrakala", "garuda", "shikhara"],
    kind: "hands",
    summary:
      "Indian classical hand gestures that stand for things in the world: pataka (flag; used for rivers, clouds, forests), hamsapaksha (swan wing), chandrakala (crescent moon), garuda (flying birds), shikhara (mountain top).",
    howTo:
      "When a lyric names one of these images, borrow the matching gesture as a brief accent, then return to your own style. A flat pataka hand moving in waves can suggest a river.",
    goodFor: ["hands", "lyric-image", "water", "wings", "star"],
    origin:
      "These gestures are listed in the classical Indian texts on dance (the Natyashastra and Abhinaya Darpana) and are used in Bharatanatyam and related forms.",
    culture: "Indian classical dance.",
    respect: "Credit the tradition by name; meanings depend on context, so check with a trained dancer before building a whole section on them.",
    sources: [S.mudraList, S.sahapediaMudra],
  },
  {
    id: "orchid-hand",
    name: "Orchid hand (lanhua zhi)",
    otherNames: ["lanhua zhi", "orchid fingers", "兰花指"],
    kind: "hands",
    summary: "A Chinese hand shape: the thumb tip touches the middle fingertip to make an oval, and the other fingers lift and curve like orchid petals.",
    howTo:
      "Use for graceful, delicate moments or flower lyrics; keep the shape soft, not rigid, while the arm moves. It pairs well with slow wrist circles.",
    goodFor: ["hands", "flower", "slow-moves", "lyric-image"],
    origin:
      "Originally used in Peking opera, where singing is accompanied by choreographed arm movements; it has since spread into Chinese dance and everyday gesture. The orchid symbolizes beauty and elegance in Chinese culture.",
    culture: "Chinese (Peking opera and Chinese classical dance).",
    sources: [S.orchid],
  },
  {
    id: "thai-hands",
    name: "Thai classical hands (curved fingers)",
    kind: "hands",
    summary: "Thai classical dance is known for graceful hand gestures and fingers bent far back toward the back of the hand.",
    howTo:
      "Use slow, curving wrist turns with fingers arched back for a calm, elegant accent. Keep it brief and credited rather than copying a full classical sequence.",
    goodFor: ["hands", "slow-moves", "wind", "lyric-image"],
    origin:
      "Thai classical dance, including khon masked dance drama (inscribed by UNESCO in 2018), was traditionally taught in royal and princely courts and dance masters' households. A Rajamangala University handbook notes its meaningful hand gestures echo Indian mudras, and that dancers can curve their fingers all the way back.",
    culture: "Thai classical dance (khon, lakhon).",
    respect: "Thai classical dance is tied to court and ritual tradition; credit it and avoid casual imitation of khon masks or sacred characters.",
    sources: [S.thaiHandbook, S.khon],
  },

  // ───────────────────────── Moves and styles ─────────────────────────
  {
    id: "point-choreography",
    name: "K-pop point choreography",
    otherNames: ["point dance", "포인트 안무"],
    kind: "style",
    summary: "A short, catchy signature move, usually in the chorus, that the audience can remember and copy.",
    howTo:
      "Design one simple, eye-catching move tied to the hook lyric and repeat it every chorus, done in tight unison. It is the move people will copy after the show.",
    goodFor: ["peak", "group", "hands", "lyric-image"],
    origin:
      "A defining feature of K-pop music-video choreography; scholar Chuyun Oh closely reads point choreographies by BTS, BIGBANG, Seventeen, PSY, EXO, BLACKPINK and TWICE in The Cambridge Companion to K-Pop (2023).",
    culture: "South Korean pop (K-pop).",
    sources: [S.kpopCompanion, S.kalgunmu],
  },
  {
    id: "finger-heart",
    name: "Heart gestures (finger heart, hand heart, arm heart)",
    otherNames: ["finger heart", "손가락 하트"],
    kind: "move",
    summary: "Making a heart shape: crossing thumb and index finger (finger heart), two cupped hands, or both arms curved over the head.",
    howTo:
      "For a 'heart' or 'love' lyric, grow the heart: finger heart near the face, to hand heart at the chest, to a big arm heart. Or touch the chest, then open the arms outward.",
    goodFor: ["heart", "lyric-image", "hands", "group"],
    origin:
      "The finger heart became a trend in South Korea and spread through K-pop. Its origin is disputed: actress Kim Hye-soo is often credited with popularizing it around 2010, G-Dragon has claimed he did it as a child, and versions existed earlier (it was once called the 'timid V'). Two-hand and arm hearts are used worldwide.",
    creator: "Disputed; often credited to Kim Hye-soo (popularizer), not confirmed.",
    culture: "South Korea (finger heart); worldwide (hand and arm hearts).",
    sources: [S.fingerHeartHuff, S.fingerHeartWiki],
  },
  {
    id: "kathak-chakkar",
    name: "Kathak spins (chakkars)",
    otherNames: ["chakkar", "chakkardar"],
    kind: "move",
    summary: "Fast, repeated pirouette-like spins on a straight, upright body, often ending sharply on a final beat.",
    howTo:
      "For a 'spinning' lyric or a fast musical run, have one dancer or a small group spin while the others hold still, then everyone lands together. Teach spotting first.",
    goodFor: ["spin", "fast-moves", "solo", "peak"],
    origin:
      "Kathak is a north Indian classical dance whose name comes from katha (story). It developed in temples and later in royal courts (Jaunpur, Lucknow, Benaras, Jaipur, Raigarh among them), absorbing Persian and Sufi influences under Mughal rule. Fast spins are one of its signatures, especially in the Lucknow and Jaipur gharanas (schools).",
    culture: "North Indian classical dance (Hindu and Muslim court traditions).",
    respect: "Kathak is a classical form with lineages (gharanas); credit it by name when you borrow its spins or footwork.",
    sources: [S.sahapediaKathak, S.kathak],
  },
  {
    id: "bollywood-accents",
    name: "Bollywood accents (jhatka, matka, nakhra)",
    kind: "style",
    summary: "Film-dance flavor: sharp accented neck, shoulder or hip moves (jhatka and matka), expressive faces (nakhra), and stylized everyday gestures like a hand on the chest.",
    howTo:
      "Add a shoulder or neck jhatka on a drum hit, or a playful facial expression, as a quick accent in a high-energy section. Keep it joyful and big.",
    goodFor: ["fast-moves", "peak", "hands", "heart", "group"],
    origin:
      "Bollywood dance comes from Hindi film song-and-dance sequences and mixes Indian classical (Kathak, Bharatanatyam), folk and Western styles. Choreographer Caesar Gonsalves says there is 'no Bollywood style as such'; famous choreographers include Saroj Khan, Farah Khan and Vaibhavi Merchant.",
    culture: "Indian Hindi-language cinema.",
    sources: [S.bollywood],
  },

  // ───────────────────────── Traditions ─────────────────────────
  {
    id: "bharatanatyam",
    name: "Bharatanatyam",
    kind: "tradition",
    summary: "A classical dance from Tamil Nadu, South India, with rhythmic footwork, a deep bent-knee stance (aramandi), expressive faces, and a full language of hand gestures.",
    howTo:
      "Borrow its ideas as accents: a crisp aramandi stance for a grounded moment, a hasta for a lyric image, or its split between pure rhythm (nritta) and storytelling (nritya). Credit the form when you do.",
    goodFor: ["hands", "lyric-image", "levels", "fast-moves"],
    origin:
      "Originally called sadir and tied to Tamil Hindu temples and devadasi dancers. After colonial bans on temple dancing, it was renamed Bharatanatyam in 1932 (proposed by E. Krishna Iyer and Rukmini Devi Arundale) and brought to concert stages; Balasaraswati, of a devadasi lineage, is also central to its 20th-century history.",
    culture: "Tamil, South Indian Hindu classical dance.",
    respect:
      "Bharatanatyam is devotional and its history includes the marginalization of the devadasi community. Credit it fully, use it respectfully, and ideally consult a trained dancer.",
    sources: [S.bharatanatyam, S.sahapediaMudra],
  },
  {
    id: "buchaechum",
    name: "Buchaechum (Korean fan dance)",
    otherNames: ["부채춤", "Korean fan dance"],
    kind: "tradition",
    summary: "A Korean dance where dancers in hanbok use large fans painted with peony blossoms to form shapes like flowers, birds, butterflies and waves.",
    howTo:
      "Even without fans, borrow its group shapes: dancers close together opening arms outward to make a blooming flower, or arms rippling to make a wave. With fans, open them one after another for a ripple.",
    goodFor: ["flower", "water", "wings", "ripple", "group", "lyric-image"],
    origin:
      "Created by dancer and choreographer Kim Baek-bong (1927–2023) in 1954 as a solo, drawing on Korean shamanic ritual dance and Joseon-era court and folk dance; she later expanded it into a group dance, which gained international attention at the 1968 Mexico City Olympics.",
    creator: "Kim Baek-bong (certain).",
    culture: "Korean.",
    respect: "Credit Kim Baek-bong by name; buchaechum's Korean origin is a point of cultural pride.",
    sources: [S.buchaechum, S.kimBaekBong, S.kimObit],
  },
  {
    id: "water-sleeves",
    name: "Water sleeves (shuixiu)",
    otherNames: ["shuixiu", "水袖", "long sleeves"],
    kind: "tradition",
    summary: "Long silk extensions on the sleeves, thrown, flicked and swirled to extend the arms and express feeling.",
    howTo:
      "Without costumes, borrow the motion: long, flowing arm throws that follow through past the hands, then a sharp flick to stop. Good for water, wind or longing.",
    goodFor: ["water", "wind", "slow-moves", "hands", "lyric-image"],
    origin:
      "Long-sleeve dancing is one of the oldest recorded Chinese dance forms, dating back at least to the Zhou dynasty. Water sleeves are central to Chinese opera and to Chinese classical dance, an art form shaped from the 1950s on, where they act as both a storytelling tool and an extension of the dancer's body.",
    culture: "Chinese (opera and Chinese classical dance).",
    sources: [S.waterSleeves, S.danceInChina],
  },
  {
    id: "thousand-hand",
    name: "Thousand-Hand Bodhisattva (Guanyin)",
    otherNames: ["千手观音", "Thousand-Hand Guanyin"],
    kind: "tradition",
    summary: "A famous Chinese group dance in which dancers in gold stand in one line so their many arms form the figure of the thousand-armed Guanyin.",
    howTo:
      "Inspiration for single-file illusions and arm ripples. Credit the piece if you quote its image.",
    goodFor: ["hands", "ripple", "group", "peak", "lyric-image"],
    origin:
      "Choreographed by Zhang Jigang and performed by hearing-impaired dancers of the China Disabled People's Performing Art Troupe, led by Tai Lihua. It was performed at the 2004 Athens Paralympics closing ceremony and on CCTV's 2005 Spring Festival Gala. The dancers follow the music through sign-language cues from teachers and vibrations.",
    creator: "Zhang Jigang (choreographer); China Disabled People's Performing Art Troupe (certain).",
    culture: "Chinese; depicts Guanyin, the Buddhist bodhisattva of compassion.",
    respect: "It depicts a sacred Buddhist figure and is closely tied to its deaf performers. Credit both; avoid parody.",
    sources: [S.thousandHands, S.cdppat, S.zhangJigang],
  },
  {
    id: "bon-odori",
    name: "Bon odori",
    otherNames: ["盆踊り", "Obon dance"],
    kind: "tradition",
    summary: "Japanese community dances done during Obon, the summer festival that welcomes ancestors' spirits; simple, repeated moves that anyone can join.",
    howTo:
      "Borrow the spirit: a simple, repeated group pattern travelling in a circle, ideal for inviting the audience in or for an ending about family and memory.",
    goodFor: ["group", "steady", "ending", "no-lyrics"],
    origin:
      "Bon odori blends ancestor worship with Buddhist ritual. The preacher Ippen (1239–89) popularized odori nenbutsu, a chanting dance; by the Muromachi period it had become folk entertainment, the model for today's bon odori. Regional styles include Gujō Odori and Nishimonai Bon Odori.",
    culture: "Japanese (Buddhist and folk tradition); also kept by Japanese American Buddhist communities at Obon festivals.",
    respect: "Bon odori honors the dead; treat it as a memorial and community dance, not a gimmick.",
    sources: [S.bonOdori],
  },
  {
    id: "saman",
    name: "Saman",
    otherNames: ["dance of a thousand hands (popular nickname)"],
    kind: "tradition",
    summary: "A dance of the Gayo people of Aceh, Indonesia, performed kneeling in tight rows with clapping, chest and thigh slaps, finger clicks, and swaying, often alternating between neighbors.",
    howTo:
      "Inspiration for seated or kneeling floor sections with body percussion, and for alternating ripples down a row (odd dancers one way, even dancers the other). Credit it if you quote its look.",
    goodFor: ["floorwork", "ripple", "group", "fast-moves", "levels", "hands"],
    origin:
      "Part of the cultural heritage of the Gayo people of Aceh province, Sumatra; a leader sits in the middle singing verses in Gayo. It is performed on national and religious holidays and in visits between villages. UNESCO inscribed it in 2011 on its list of heritage in need of urgent safeguarding.",
    culture: "Gayo people of Aceh, Indonesia (Muslim community tradition).",
    respect: "Saman is a living community tradition that UNESCO lists as endangered; credit the Gayo people and don't present a copy as the real thing.",
    sources: [S.saman],
  },
  {
    id: "tinikling",
    name: "Tinikling",
    kind: "tradition",
    summary: "A Philippine folk dance in which dancers step and hop between two bamboo poles that are tapped on the ground and clapped together.",
    howTo:
      "Inspiration for quick, light footwork and partner timing. The rhythm is in threes (tap, tap, close), and it speeds up as the dance goes on.",
    goodFor: ["fast-moves", "partner", "speeds-up", "wings"],
    origin:
      "From Leyte in the Visayas. It is named after the tikling, a rail bird, and imitates the bird stepping between grass stems and dodging bamboo traps. A popular story says it came from a Spanish-era punishment, but Wikipedia notes there is no historical basis for that, and its dating is debated.",
    culture: "Filipino (Leyte, Visayas).",
    respect: "Often taught as the Philippines' national dance; credit it and its bird imagery rather than the punishment legend.",
    sources: [S.tinikling, S.tiniklingUsc],
  },
  {
    id: "singkil",
    name: "Singkil",
    kind: "tradition",
    summary: "A Maranao dance from the southern Philippines in which a princess, twirling fans, weaves between crisscrossed clapping bamboo poles.",
    howTo:
      "Inspiration for regal, controlled fan or hand movement over fast footwork. If you quote it, credit the Maranao and the staged version you are drawing on.",
    goodFor: ["hands", "fast-moves", "solo", "partner"],
    origin:
      "A Maranao dance (Lake Lanao region), named for the bells worn on the princess's ankles; its origins are debated and some call it relatively new. The Bayanihan Philippine National Folk Dance Company reworked it into a famous staged 'Princess Dance' with a prince and a story from the Darangen epic.",
    culture: "Maranao (Muslim Filipino) people of Mindanao.",
    respect:
      "Critics note the staged version departs from Maranao customs. Credit the Maranao, and say whether you mean the community dance or the Bayanihan stage version.",
    sources: [S.singkil],
  },
  {
    id: "lion-dance",
    name: "Lion dance",
    otherNames: ["舞狮", "northern lion", "southern lion"],
    kind: "tradition",
    summary: "A Chinese dance where performers inside a lion costume bring it to life to drums and gongs, especially at Lunar New Year, to welcome good fortune.",
    howTo:
      "Borrow its percussion-driven energy and its lion postures (low horse stance, alert head turns) as an accent. Real lion dance takes years of martial arts training.",
    goodFor: ["fast-moves", "levels", "peak", "intro"],
    origin:
      "Performed for good fortune at Chinese New Year and celebrations. There are two main styles: northern lions (larger, long manes) and southern lions (with a horn). Troupes are often part of martial arts associations, and dancers train for years in stances like ma bu (horse stance).",
    culture: "Chinese and Chinese diaspora communities.",
    respect: "Lion dance is tied to blessing rituals (such as the awakening ceremony) and martial arts lineages. Credit it and invite a lion dance troupe rather than imitating the lion.",
    sources: [S.lionDance],
  },
  {
    id: "peacock-dance",
    name: "Peacock dance",
    otherNames: ["Spirit of the Peacock", "雀之灵"],
    kind: "tradition",
    summary: "Chinese dance imagery of the peacock: arms and hands forming the bird's head, neck and spreading wings.",
    howTo:
      "For bird, wing or beauty lyrics: shape one hand like a bird's head and ripple the arm like a neck, or open both arms like a fanning tail. Slow, rippling arm waves read as feathers.",
    goodFor: ["wings", "hands", "slow-moves", "solo", "lyric-image"],
    origin:
      "Peacock dances are part of the folk tradition of the Dai people of Yunnan. Yang Liping's solo Spirit of the Peacock (1986) won first prize at China's Second National Dance Competition; she drew on images like a peacock flying with wings open and invented boneless-looking arm vibrations, and her piece differs from Dai folk versions.",
    creator: "Yang Liping created Spirit of the Peacock (certain); the folk peacock dance has no single creator.",
    culture: "Dai people of Yunnan (folk); Chinese concert dance (Yang Liping).",
    respect: "Credit the Dai folk tradition separately from Yang Liping's own artistic version.",
    sources: [S.peacock],
  },

  // ───────────────────────── Asian American dance ─────────────────────────
  {
    id: "aa-collegiate-hiphop",
    name: "Asian American collegiate hip-hop teams (Kaba Modern and the VIBE scene)",
    kind: "style",
    summary: "A scene of Asian American college hip-hop dance teams and competitions that grew out of campus cultural clubs from the 1990s on.",
    howTo:
      "Its signature is tight, detailed group choreography with lots of formation changes and visual tricks, made for a front-facing audience. A natural reference point for AADT pieces.",
    goodFor: ["group", "formation-change", "hands", "fast-moves"],
    origin:
      "Arnel Calvario, a Filipino American student at UC Irvine, founded Kaba Modern in 1992 from a Pilipino Culture Night performance for the Kababayan club. Similar teams spread to other clubs and campuses, and Calvario and friends founded the VIBE competition in 1995. Six Kaba Modern members placed in the top three on MTV's America's Best Dance Crew in 2008.",
    creator: "Kaba Modern founded by Arnel Calvario (certain).",
    culture: "Asian American (especially Filipino American) college communities, Southern California.",
    respect: "Hip-hop is a Black and Latino art form; dancers in this scene stress learning that history alongside their own.",
    sources: [S.kabaNbc, S.viceBelonging],
  },
  {
    id: "aa-abdc-crews",
    name: "Asian American dance crews: Quest Crew and Poreotics",
    kind: "style",
    summary: "Asian American crews that won MTV's America's Best Dance Crew, known for tricks and showmanship (Quest) and precise popping and robotics in dark glasses (Poreotics).",
    howTo:
      "Reference them for illusions, isolations and precise robotic hits (Poreotics) or acrobatic, playful group concepts (Quest).",
    goodFor: ["fast-moves", "group", "hands", "peak"],
    origin:
      "Quest Crew, from Artesia, California, won season 3 of America's Best Dance Crew (2009) and the season 8 all-star title (2015). Poreotics, founded in 2007 in Westminster, California by Vietnamese and Filipino American dancers, won season 5 (2010).",
    creator: "Quest Crew; Poreotics (founded by Matthew 'Dumbo' Nguyen and others).",
    culture: "Asian American hip-hop, Southern California.",
    sources: [S.questCrew, S.poreotics],
  },
  {
    id: "keone-mari",
    name: "Keone and Mari Madrid: storytelling choreography",
    kind: "style",
    summary: "A husband-and-wife choreography team known for telling stories through detailed, gestural movement that starts from the music.",
    howTo:
      "Start from the song's story: ask what each line means and find a gesture for it, then blend gestures into the groove. Useful when lyrics carry a clear story.",
    goodFor: ["lyric-image", "hands", "partner", "slow-moves"],
    origin:
      "Based in San Diego, the Madrids rose through viral YouTube dance videos, then created the immersive show Beyond Babel (inspired by Romeo and Juliet), choreographed Disney's short Us Again (2021), and directed and choreographed the musical Once Upon a One More Time. They describe working by freestyling, then meeting in the middle with gestural storytelling.",
    creator: "Keone Madrid and Mari Madrid (certain).",
    sources: [S.keoneTheaterMania, S.keoneDanceSpirit],
  },

  // ───────────────────────── Lyric and interpretive images ─────────────────────────
  {
    id: "image-water",
    name: "Lyric image: water, waves, rain",
    kind: "move",
    summary: "Ways to show water: rolling waves through a line, flowing arms, rising and sinking.",
    howTo:
      "Have the group rise and sink in canon like a wave passing through; use smooth, continuous arms (Laban's glide or float); try a flat hand moving in waves like the pataka gesture for a river; or long sleeve-like arm throws.",
    goodFor: ["water", "lyric-image", "ripple", "slow-moves", "no-lyrics"],
    origin:
      "Doris Humphrey's Water Study (1928), performed in silence, builds wave imagery from breath rhythm and dancers rising and sinking in canon. Indian classical dance uses the pataka gesture for rivers, and Chinese water sleeves are named for their rippling motion.",
    sources: [S.waterStudy, S.uwHumphrey, S.mudraList],
  },
  {
    id: "image-flower",
    name: "Lyric image: flower, blooming",
    kind: "move",
    summary: "A closed shape that opens: hands, arms or the whole group blooming outward.",
    howTo:
      "Go from a lotus bud (padmakosha) to full bloom (alapadma) with the hands, or gather the group tightly in the center and open outward like petals, as Korean fan dancers do. The orchid hand adds a delicate touch.",
    goodFor: ["flower", "lyric-image", "hands", "group", "slow-moves"],
    origin:
      "Blooming lotus gestures come from Indian classical dance (padmakosha and alapadma). Korean buchaechum (Kim Baek-bong, 1954) forms flower shapes with fans, and the Chinese orchid hand comes from Peking opera.",
    respect: "Credit the tradition you borrow from: Indian classical dance, Korean buchaechum, or Peking opera.",
    sources: [S.sahapediaMudra, S.buchaechum, S.orchid],
  },
  {
    id: "image-heart",
    name: "Lyric image: heart, love",
    kind: "move",
    summary: "Ways to show the heart: hands to the chest, heart shapes with fingers, hands or arms.",
    howTo:
      "Lead with the chest, press a hand to the heart, or build a heart from small (finger heart) to large (arm heart). Opening the arms outward from the chest reads as giving love.",
    goodFor: ["heart", "lyric-image", "hands", "slow-moves"],
    origin:
      "Heart shapes are a global gesture; the finger heart in particular spread from South Korean pop culture, with a disputed origin (see the finger heart entry). Bollywood dance uses a hand-on-chest step as a stylized everyday gesture.",
    sources: [S.fingerHeartHuff, S.bollywood],
  },
  {
    id: "image-wings",
    name: "Lyric image: wings, birds, flying",
    kind: "move",
    summary: "Arms as wings, hands as birds, and light, lifting movement.",
    howTo:
      "Ripple the arms from shoulder to fingertips like wings, use hamsapaksha (swan wing) or garuda (flying bird) hands, or form a peacock head with one hand. Light jumps and runs feel like flight.",
    goodFor: ["wings", "lyric-image", "hands", "slow-moves", "ripple"],
    origin:
      "Indian classical dance has hand gestures for swans and flying birds; Chinese peacock dance (Dai folk tradition; Yang Liping's Spirit of the Peacock, 1986) shapes the bird with the arms and hands; Philippine tinikling imitates the tikling bird.",
    sources: [S.mudraList, S.peacock, S.tinikling],
  },
  {
    id: "image-wind",
    name: "Lyric image: wind, air, floating",
    kind: "move",
    summary: "Light, indirect, drifting movement that seems carried by air.",
    howTo:
      "Use Laban's float (light, indirect, sustained) and flick (light, indirect, sudden) efforts; let a gust ripple through the group from one side of the stage. Sleeve-like arm throws or fluttering fingers add detail.",
    goodFor: ["wind", "lyric-image", "ripple", "slow-moves"],
    origin:
      "Not one tradition: this applies Laban's effort qualities. Writers have long described Thai classical dance in these terms; Anna Leonowens wrote of dancers' bodies moving like fluttering leaves in a soft breeze (quoted in the Rajamangala University handbook).",
    sources: [S.lma, S.thaiHandbook],
  },
  {
    id: "image-fire",
    name: "Lyric image: fire, burning, energy",
    kind: "move",
    summary: "Flickering, rising, sudden movement: sharp flicks, vibrating hands, bursts upward.",
    howTo:
      "Use quick, light flicks and dabs in the hands and fingers, rising from low to high like flames, and a sharp burst outward on the hit. Staggered timing across dancers looks like flickering.",
    goodFor: ["fire", "lyric-image", "fast-moves", "levels", "peak"],
    origin:
      "Not one tradition: this is Groovy's suggestion built on Laban's effort actions (flick, dab, slash) and the general advice to match sharp textures to sharp sounds.",
    sources: [S.lma, S.musicality],
  },
  {
    id: "image-sky",
    name: "Lyric image: stars, moon, sky",
    kind: "move",
    summary: "Reaching, opening and sparkling shapes; gestures for the moon.",
    howTo:
      "Open fingers wide and flicker them for stars, reach high and freeze for a star shape, or use alapadma (full moon) and chandrakala (crescent moon) hands from Indian classical dance.",
    goodFor: ["star", "lyric-image", "hands", "levels"],
    origin:
      "The moon gestures come from Indian classical dance (alapadma for the full moon, chandrakala for the crescent). The star ideas are Groovy's own suggestions, not a tradition.",
    sources: [S.mudraList, S.sahapediaMudra],
  },
  {
    id: "image-spin",
    name: "Lyric image: spinning, turning, whirling",
    kind: "move",
    summary: "Turns of every size: chakkars, pirouettes, floor spins, and group rotations.",
    howTo:
      "Match the size of the spin to the music: quick Kathak-style chakkars for a fast run, a slow turn with arms open for a dreamy line, or the whole formation rotating around the center. Breaking power moves spin on the floor.",
    goodFor: ["spin", "lyric-image", "fast-moves", "peak", "floorwork"],
    origin:
      "Fast spins are a signature of Kathak (north Indian classical dance). Breaking's power moves are acrobatic spins and rotations from the Bronx in the 1970s.",
    sources: [S.sahapediaKathak, S.kathak, S.redBullBreaking],
  },
];
