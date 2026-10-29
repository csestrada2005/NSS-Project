// Generado por scripts/importTaste.mjs (Taste Skill, MIT, commit 12af471). No editar a mano.
export default [
  {
    "id": "name-under-photograph",
    "name": "Name under a photograph",
    "archetype": "giant-wordmark",
    "directions": [
      "name-as-monument",
      "place-carries-it",
      "dark-room"
    ],
    "needs": [],
    "idea": "Fit the size to the length of the name so it never wraps. No logo is repeated: the name is the logo. Nothing else is on the screen."
  },
  {
    "id": "stacked-name-two-inks",
    "name": "Stacked name, two inks",
    "archetype": "type-poster",
    "directions": [
      "name-as-monument",
      "colour-chapters",
      "type-only-statement"
    ],
    "needs": [],
    "idea": "Line one is set in the light ink and line two in the dark ink, so the break reads as a change of voice: split a two-word name between the lines, or break one long name with a hyphen at a syllable. The bottom-left corner stays empty. The next section begins as a different flat field exactly at the fold."
  },
  {
    "id": "photograph-for-a-letter",
    "name": "Photograph for a letter",
    "archetype": "giant-wordmark",
    "directions": [
      "name-as-monument",
      "sentence-as-layout"
    ],
    "needs": [],
    "idea": "One photograph is set into the line as if it were a glyph. Build the line as an inline-flex row with `align-items: baseline` and size the frame in em so it scales with the type; square corners, `object-fit: cover`."
  },
  {
    "id": "name-split-to-corners",
    "name": "Name split to corners",
    "archetype": "pinned-stage",
    "directions": [
      "pinned-poster",
      "name-as-monument"
    ],
    "needs": [],
    "idea": "The name is cut into two halves that stay pinned to opposite corners while the page passes between them. The rest of the panel is empty. Later panels, full-height photographs and text panels of different widths, scroll under the pinned halves for three to five viewports; then the layer releases into ordinary sections."
  },
  {
    "id": "pinned-title-over-portraits",
    "name": "Pinned title over portraits",
    "archetype": "pinned-stage",
    "directions": [
      "pinned-poster",
      "name-as-monument"
    ],
    "needs": [],
    "idea": "A pale flat ground. Bottom-right: the single action as a solid rectangular button. As the page scrolls, further portraits of identical ratio and position replace the first, five to eight in all, each bringing its own flat ground colour sampled from the photograph, before the layer releases."
  },
  {
    "id": "sentence-with-photo-strip",
    "name": "Sentence with a photo strip",
    "archetype": "inline-media-sentence",
    "directions": [
      "sentence-as-layout",
      "place-carries-it"
    ],
    "needs": [],
    "idea": "A warm flat ground with no navigation bar. The photograph shows the thing the sentence names: a wide view of the place, taken from above or along a horizon, so it survives the letterbox crop."
  },
  {
    "id": "sentence-split-by-frame",
    "name": "Sentence split by a frame",
    "archetype": "inline-media-sentence",
    "directions": [
      "sentence-as-layout",
      "pinned-poster",
      "product-performs"
    ],
    "needs": [],
    "idea": "A white or pale ground. The stage is sticky; the reel advances three or four steps while the two halves of the sentence hold their place. The other corners stay empty."
  },
  {
    "id": "headline-across-two-fields",
    "name": "Headline across two fields",
    "archetype": "colour-field",
    "directions": [
      "colour-chapters",
      "sentence-as-layout",
      "type-only-statement"
    ],
    "needs": [],
    "idea": "The viewport is two flat fields meeting at exactly half height: paper above, one saturated colour below, with a hard edge and nothing drawn on it. The type changes ink where it crosses: above the seam it takes the accent ink, below it a deep ink two steps darker than the lower field, as if submerged."
  },
  {
    "id": "swatch-column-beside-view",
    "name": "Swatch column beside the view",
    "archetype": "split",
    "directions": [
      "colour-chapters",
      "place-carries-it"
    ],
    "needs": [],
    "idea": "The five colours are sampled from the photograph, ordered light to dark, and each is the ground colour of the section its link scrolls to. There is no other navigation."
  },
  {
    "id": "film-title-on-bottom-edge",
    "name": "Film title, bottom edge",
    "archetype": "bottom-anchored-type",
    "directions": [
      "place-carries-it",
      "name-as-monument"
    ],
    "needs": [],
    "idea": "Directly above its right end, right-aligned, sits the single action as a small paper-coloured rectangular button. The central half of the screen belongs to the view."
  },
  {
    "id": "small-name-open-sky",
    "name": "Small name, open sky",
    "archetype": "fullbleed-media",
    "directions": [
      "place-carries-it",
      "uneven-photographs"
    ],
    "needs": [],
    "idea": "All type is white and stays out of that empty zone. If a lower corner is too bright for white type, darken that corner alone with a neutral scrim. The page below opens on plain paper with one narrow paragraph and wide empty margins."
  },
  {
    "id": "invitation-card-cropped",
    "name": "Invitation card, cropped",
    "archetype": "artefact",
    "directions": [
      "page-is-the-object"
    ],
    "needs": [],
    "idea": "A flat field of one soft colour fills the viewport. The card is a filled shape with scalloped inner corners, made with `clip-path` or with four corner circles in the field colour, and no outline."
  },
  {
    "id": "card-over-dim-room",
    "name": "Card over a dim room",
    "archetype": "artefact",
    "directions": [
      "page-is-the-object",
      "pinned-poster",
      "dark-room"
    ],
    "needs": [],
    "idea": "There is no navigation outside the card. The card is `position: sticky`: as the page scrolls it shrinks with `transform: scale` toward the bottom-left corner and stays there as a ticket-sized stub while photographs of differing sizes pass on a flat ground."
  },
  {
    "id": "tabbed-folder-stack",
    "name": "Tabbed folder stack",
    "archetype": "artefact",
    "directions": [
      "page-is-the-object",
      "one-motif",
      "colour-chapters"
    ],
    "needs": [],
    "idea": "A dark flat ground. Each folder links to its section and lends that section its ground colour. The tab shape returns as the button's top corners."
  },
  {
    "id": "striped-card-beside-room",
    "name": "Striped card beside the room",
    "archetype": "split",
    "directions": [
      "one-motif",
      "page-is-the-object",
      "split-stage"
    ],
    "needs": [],
    "idea": "One ink on paper; the photograph supplies every other colour."
  },
  {
    "id": "giant-cropped-shape",
    "name": "Giant cropped shape",
    "archetype": "colour-field",
    "directions": [
      "one-motif",
      "colour-chapters"
    ],
    "needs": [],
    "idea": "A plain ground with one flat shape at enormous scale. The shape is the simplest geometry found in the subject (a circle, a ring segment, a chamfered block, an arch), drawn in CSS or as a single inline SVG path and filled with the accent colour. If the subject has a true pair (two accounts, two modes), a second shape in a second flat colour overlaps the first by a quarter with `mix-blend-mode: multiply`."
  },
  {
    "id": "fragment-on-shaped-stage",
    "name": "Fragment on a shaped stage",
    "archetype": "split",
    "directions": [
      "product-performs",
      "one-motif",
      "colour-chapters"
    ],
    "needs": [],
    "idea": "A neutral ground. Its top-left corner is cut with the product's own shape using `clip-path` (a notch, a chamfer or a tab two columns wide), the only decoration on the page. Mark its root with data-ui."
  },
  {
    "id": "control-reads-the-page",
    "name": "Control that reads the page",
    "archetype": "split",
    "directions": [
      "product-performs",
      "quiet-instrument",
      "dark-room"
    ],
    "needs": [],
    "idea": "Mark its root with data-ui so the product's own radii and borders apply inside it."
  },
  {
    "id": "controls-on-the-sentence",
    "name": "Controls on the sentence",
    "archetype": "type-poster",
    "directions": [
      "product-performs",
      "sentence-as-layout",
      "type-only-statement"
    ],
    "needs": [],
    "idea": "It is set in a variable font and it is the demonstration. Each one works: dragging the first changes the headline's weight through `font-variation-settings`, the second changes its letter-spacing, the third toggles uppercase. Mark each chip's root with data-ui."
  },
  {
    "id": "column-on-one-line",
    "name": "Column on one line",
    "archetype": "quiet-column",
    "directions": [
      "quiet-instrument",
      "product-performs"
    ],
    "needs": [],
    "idea": "Mark the panel's root with data-ui. The right half of the screen is blank on purpose, and nothing spans the full width until the footer."
  },
  {
    "id": "single-object-on-plinth",
    "name": "Single object on a plinth",
    "archetype": "object-centre",
    "directions": [
      "quiet-instrument",
      "hero-object",
      "specimen-catalogue"
    ],
    "needs": [
      "product-photo"
    ],
    "idea": "Further objects replace the first in the same position by crossfade, each scaled to the same visual mass. There is no navigation. Nothing else touches the edges, and the object never grows beyond half the viewport height."
  },
  {
    "id": "object-crops-three-edges",
    "name": "Object cropped by three edges",
    "archetype": "object-centre",
    "directions": [
      "hero-object",
      "loud-flat-poster"
    ],
    "needs": [
      "product-photo"
    ],
    "idea": "It sits behind the object in the stacking order, so the object's right-hand contour tucks over the first one or two letters of each line. Nothing else is on the screen: no second image, no list."
  },
  {
    "id": "object-splits-the-headline",
    "name": "Object splits the headline",
    "archetype": "object-centre",
    "directions": [
      "hero-object",
      "sentence-as-layout",
      "dark-room"
    ],
    "needs": [
      "product-photo"
    ],
    "idea": "One deep, flat ground colour. The type lies above the object in the stacking order in the light ink, so every letter stays readable where it crosses. Wordmark top-left; three text links top-centre; the single action top-right as a small light rectangular tab, the only light solid on the screen."
  },
  {
    "id": "object-on-the-seam",
    "name": "Object on the seam",
    "archetype": "object-centre",
    "directions": [
      "hero-object",
      "quiet-instrument"
    ],
    "needs": [
      "product-photo"
    ],
    "idea": "A white or very pale page organised by one change of tone. Type is small and exact."
  },
  {
    "id": "statement-beside-specimen-mosaic",
    "name": "Statement beside specimen mosaic",
    "archetype": "mosaic",
    "directions": [
      "specimen-catalogue",
      "split-stage",
      "uneven-photographs"
    ],
    "needs": [
      "product-photo"
    ],
    "idea": "Five cells are left empty so the tiles stagger; one tile spans two columns and two rows; the rightmost column is cropped by the viewport edge. Two text links sit top-right over the darker field. The right half may be position: sticky while the left scrolls."
  },
  {
    "id": "specimen-wall-docked-panel",
    "name": "Specimen wall, docked panel",
    "archetype": "tiles",
    "directions": [
      "specimen-catalogue",
      "dense-tiles",
      "contact-sheet"
    ],
    "needs": [
      "product-photo"
    ],
    "idea": "There is no header and no display headline: the whole viewport is a wall of specimens. Nothing else overlays the wall."
  },
  {
    "id": "single-specimen-name-list",
    "name": "Single specimen with name list",
    "archetype": "object-centre",
    "directions": [
      "specimen-catalogue",
      "borrowed-category",
      "hero-object"
    ],
    "needs": [
      "product-photo"
    ],
    "idea": "Borrowed from a museum plinth. Choosing a name swaps the item and the tile colour."
  },
  {
    "id": "shouted-headline-rising-photo",
    "name": "Shouted headline, rising photograph",
    "archetype": "type-poster",
    "directions": [
      "borrowed-category",
      "loud-flat-poster"
    ],
    "needs": [],
    "idea": "Borrowed from a fashion drop. A near-white or single flat colour field. The photograph is the only colour on the screen."
  },
  {
    "id": "counter-object-wide-wordmark",
    "name": "Counter object, wide wordmark",
    "archetype": "object-centre",
    "directions": [
      "borrowed-category",
      "dark-room",
      "hero-object"
    ],
    "needs": [],
    "idea": "Borrowed from a watch or perfume counter. One flat charcoal field. The bottom fifth and both outer quarters of the screen stay empty and dark."
  },
  {
    "id": "text-band-then-sheet",
    "name": "Text band, then sheet",
    "archetype": "index",
    "directions": [
      "contact-sheet",
      "dark-room"
    ],
    "needs": [],
    "idea": "Lists run one item per line. Frames have square corners and sit directly on the ground with no border and no caption on the image."
  },
  {
    "id": "sheet-with-text-cell",
    "name": "Sheet with a text cell",
    "archetype": "mosaic",
    "directions": [
      "contact-sheet",
      "dense-tiles"
    ],
    "needs": [],
    "idea": "There is no header."
  },
  {
    "id": "lit-strip-four-corners",
    "name": "Lit strip, four corners",
    "archetype": "index",
    "directions": [
      "dark-room",
      "contact-sheet"
    ],
    "needs": [],
    "idea": "One near-black field with a single lit band. The top quarter and the bottom quarter of the screen stay empty and dark. The strip scrolls sideways with overflow-x: auto and scroll-snap; never hijack vertical scroll."
  },
  {
    "id": "mosaic-masthead-title-on-axis",
    "name": "Mosaic masthead, title on axis",
    "archetype": "mosaic",
    "directions": [
      "editorial-report",
      "colour-chapters"
    ],
    "needs": [],
    "idea": "One photograph spans two columns and one colour tile spans both rows; cells butt together with no gap."
  },
  {
    "id": "narrow-talk-wide-headline",
    "name": "Narrow talk, wide headline",
    "archetype": "type-poster",
    "directions": [
      "editorial-report",
      "loud-flat-poster"
    ],
    "needs": [],
    "idea": "The column's lower third is empty."
  },
  {
    "id": "waterline-headline",
    "name": "Waterline headline",
    "archetype": "colour-field",
    "directions": [
      "loud-flat-poster",
      "type-only-statement",
      "colour-chapters"
    ],
    "needs": [],
    "idea": "Two flat fields fill the viewport and meet at exactly half height: the upper one paper or white, the lower one a saturated palette colour. No image. Above the seam the letters take the accent ink; below it they switch to a deep ink, as if under water."
  },
  {
    "id": "flush-left-shout-seam-photo",
    "name": "Flush-left shout, seam photograph",
    "archetype": "type-poster",
    "directions": [
      "loud-flat-poster",
      "borrowed-category"
    ],
    "needs": [],
    "idea": "Borrowed from a street poster or zine."
  },
  {
    "id": "menu-column-sticky-photo",
    "name": "Menu column, sticky photograph",
    "archetype": "split",
    "directions": [
      "split-stage",
      "place-carries-it"
    ],
    "needs": [],
    "idea": "Left panel: a filled paper-colour sheet set like a menu card, everything centred. The lower quarter of the sheet is empty before the first section begins."
  },
  {
    "id": "inset-photo-wordmark-crossing",
    "name": "Inset photograph, crossing wordmark",
    "archetype": "split",
    "directions": [
      "split-stage",
      "dark-room",
      "name-as-monument"
    ],
    "needs": [],
    "idea": "One deep, dark flat field. There is no logo at the top."
  },
  {
    "id": "anchored-text-specimen-half",
    "name": "Anchored text, specimen half",
    "archetype": "split",
    "directions": [
      "split-stage",
      "specimen-catalogue",
      "hero-object"
    ],
    "needs": [
      "product-photo"
    ],
    "idea": "The viewport is split exactly in half by two flat tones that meet at a clean vertical edge: the ground on the left, a palette colour on the right. As the left column scrolls through the catalogue, the tile's item and colour swap to match the entry in view. One text link sits top-right on the colour field."
  },
  {
    "id": "two-by-two-board",
    "name": "Two-by-two board",
    "archetype": "tiles",
    "directions": [
      "dense-tiles",
      "editorial-report"
    ],
    "needs": [],
    "idea": "Below it the rest of the viewport is a two-by-two grid. Top-right and bottom-left: photographs covering their tiles (object-fit: cover), both greyscale so they read as one picture continued across the board. Text never centres inside a tile."
  },
  {
    "id": "name-band-and-rails",
    "name": "Name band and rails",
    "archetype": "tiles",
    "directions": [
      "dense-tiles",
      "name-as-monument"
    ],
    "needs": [],
    "idea": ""
  },
  {
    "id": "stepped-title-two-photos",
    "name": "Stepped title, two photographs",
    "archetype": "type-poster",
    "directions": [
      "uneven-photographs",
      "place-carries-it"
    ],
    "needs": [],
    "idea": "Two photographs are placed against the step, both with square corners."
  },
  {
    "id": "three-prints-one-line",
    "name": "Three prints, one line",
    "archetype": "mosaic",
    "directions": [
      "uneven-photographs"
    ],
    "needs": [],
    "idea": "Photographs lead and the type stays small."
  },
  {
    "id": "two-prints-in-darkness",
    "name": "Two prints in darkness",
    "archetype": "object-centre",
    "directions": [
      "dark-room",
      "uneven-photographs"
    ],
    "needs": [],
    "idea": "Two low-key photographs sit in the dark like lit exhibits, both with square corners and no frame. Nothing else is on screen."
  },
  {
    "id": "two-line-statement-full-width",
    "name": "Two-line statement, full width",
    "archetype": "type-poster",
    "directions": [
      "type-only-statement",
      "loud-flat-poster"
    ],
    "needs": [],
    "idea": "Paper and ink only; no image. The first line is flush to the left margin and the second flush to the right margin, so the pair spans the full width and steps across the screen. There is no colour beyond ground and ink."
  },
  {
    "id": "void-then-statement-on-axis",
    "name": "Void, then statement on axis",
    "archetype": "bottom-anchored-type",
    "directions": [
      "type-only-statement",
      "editorial-report"
    ],
    "needs": [],
    "idea": "Everything else hangs from the same axis in the bottom third. Nothing sits in the left zone above it. No image and no shape; the ground is one flat tone and the ink one colour."
  },
  {
    "id": "colour-field-two-ink-statement",
    "name": "Colour field, two-ink statement",
    "archetype": "colour-field",
    "directions": [
      "type-only-statement",
      "loud-flat-poster",
      "colour-chapters"
    ],
    "needs": [],
    "idea": "One saturated flat colour covers the whole viewport; there is no navigation bar and no image. A long name may be broken across the two lines with a hyphen if the second half reads as a word of its own. The bottom-left quarter stays empty colour."
  },
  {
    "id": "one-word-cropped",
    "name": "One word, cropped",
    "archetype": "giant-wordmark",
    "directions": [
      "type-only-statement",
      "name-as-monument"
    ],
    "needs": [],
    "idea": "A single word is the whole composition, set so large that the viewport crops it. No image. Raise the size until both end letters are cut; three to five letters stay fully visible and the word still reads."
  },
  {
    "id": "window-opens-to-the-edges",
    "name": "Window that opens to the edges",
    "archetype": "pinned-stage",
    "directions": [
      "pinned-poster",
      "place-carries-it",
      "hero-object"
    ],
    "needs": [],
    "idea": "A flat paper or pale ground, and one picture seen through a small window that becomes the whole screen as the page scrolls. Without scroll timelines, or under reduced motion, show the open picture with the headline over a neutral scrim in its bottom-left corner."
  },
  {
    "id": "ring-of-frames-around-the-headline",
    "name": "Ring of frames around the headline",
    "archetype": "mosaic",
    "directions": [
      "contact-sheet",
      "dark-room",
      "name-as-monument"
    ],
    "needs": [],
    "idea": "One near-black or deep flat field. Place the frames with a few lines of trigonometry (left and top in percentages) and keep them still; the wheel scrolls the page as usual."
  },
  {
    "id": "navigation-on-the-midline",
    "name": "Navigation on the midline",
    "archetype": "fullbleed-media",
    "directions": [
      "place-carries-it",
      "quiet-instrument",
      "dark-room"
    ],
    "needs": [],
    "idea": "There is no headline block and nothing in the top or bottom bands. A second full-bleed photograph, a closer detail of the same subject, follows directly beneath, so the rail is seen crossing two pictures before it reaches the top."
  },
  {
    "id": "title-in-the-sky-line-on-the-horizon",
    "name": "Title in the sky, line on the horizon",
    "archetype": "fullbleed-media",
    "directions": [
      "place-carries-it",
      "hero-object",
      "sentence-as-layout"
    ],
    "needs": [],
    "idea": "All type is in one ink chosen against the sky; on a pale sky use the photograph's darkest tone rather than black. Nothing else crosses the lower half."
  },
  {
    "id": "name-across-the-middle",
    "name": "Name across the middle",
    "archetype": "giant-wordmark",
    "directions": [
      "name-as-monument",
      "type-only-statement",
      "loud-flat-poster"
    ],
    "needs": [],
    "idea": "Paper and ink only; no picture on the first screen. The name returns in the footer at the same width with ground and ink swapped and a two-line invitation above it, so the page closes like a bracket."
  },
  {
    "id": "square-over-a-moving-line",
    "name": "Square over a moving line",
    "archetype": "type-poster",
    "directions": [
      "name-as-monument",
      "place-carries-it",
      "loud-flat-poster"
    ],
    "needs": [],
    "idea": "A white or pale flat ground. It shows the subject's best detail. In the study the photograph sits on top of the words; here nothing lies on top of a headline."
  },
  {
    "id": "two-doors-on-a-dark-wall",
    "name": "Two doors on a dark wall",
    "archetype": "split",
    "directions": [
      "dark-room",
      "quiet-instrument"
    ],
    "needs": [],
    "idea": "For a subject with two halves a visitor must choose between: two exhibitions, two audiences, two places, two collections. One near-black flat field. The page continues below with the two halves in order, so each door is also an anchor to its half."
  },
  {
    "id": "title-from-top-to-bottom-edge",
    "name": "Title from the top edge to the bottom edge",
    "archetype": "bottom-anchored-type",
    "directions": [
      "place-carries-it",
      "name-as-monument",
      "dark-room"
    ],
    "needs": [],
    "idea": "Choose a picture whose upper-left and lower-right are calm enough for the type, or lay a neutral scrim under those two corners only."
  },
  {
    "id": "line-up-on-an-arc",
    "name": "Line-up on an arc",
    "archetype": "object-centre",
    "directions": [
      "specimen-catalogue",
      "hero-object",
      "dark-room"
    ],
    "needs": [
      "product-photo"
    ],
    "idea": "For a range: flavours, colourways, editions, sizes. One deep flat ground, which may take the current item's own colour. No arrows drawn on the screen and no counter."
  },
  {
    "id": "view-with-two-cards-in-the-corner",
    "name": "View with two cards in the corner",
    "archetype": "fullbleed-media",
    "directions": [
      "place-carries-it",
      "hero-object",
      "editorial-report"
    ],
    "needs": [],
    "idea": "One photograph or muted film fills the viewport, `object-fit: cover`, with the subject in the right half. They are the next steps after the single action, which is a solid rectangle top-right beside a menu word."
  }
];
