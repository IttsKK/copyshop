import { CATEGORY_BY_ID, MODULE_BY_ID, type StackModuleId } from './moduleCatalog'
import { persistedStore, useStore } from './state/store'

/**
 * What's new, version by version: the page a new version opens on its first
 * run (WhatsNewDialog), and the New tags on modules it added.
 *
 * One entry per release, newest first, written when the release is. Each
 * thing in it is either a module (`module`: its name, picture and where it
 * is come from the module list, and the page offers to show it) or another
 * change (`title`, with `where` it is found). `line` says what it does, in a
 * sentence; no more. Keep a release to the things a user would notice.
 *
 * Each thing is one `kind`, shown with its own mark and in this order:
 * - `new`: something you couldn't do before (a module, a command, a setting).
 * - `improved`: something you already had, working better or faster.
 * - `fixed`: something that went wrong and now doesn't.
 *
 * Write it from what the user sees, not how it was built, and say what they
 * gain. A feature is announced once, as `new`: polish and fixes that land
 * close behind it are part of shipping it, so they get no entry of their own
 * and don't reword the first one. A fix to something older than that is an
 * ordinary `fixed` entry.
 */
export type ChangeKind = 'new' | 'improved' | 'fixed'

/** The order a release lists its things in. */
export const KIND_ORDER: ChangeKind[] = ['new', 'improved', 'fixed']

export interface NewThing {
  kind: ChangeKind
  /** A module added: named, pictured and placed from the module list. */
  module?: StackModuleId
  /** Anything else: its name. */
  title?: string
  /** What it does or what changed, in one plain sentence. */
  line: string
  /** Where to find it, when it isn't a module ("Settings › General"). */
  where?: string
  /** Something to get right here: precise selection's models (PreciseDownloadButton). */
  download?: 'precise'
}

export interface Release {
  version: string
  /** When it came out (YYYY-MM-DD). */
  date: string
  things: NewThing[]
}

export const RELEASES: Release[] = [
  {
    version: '1.10.1',
    date: '2026-12-19',
    things: [
      {
        kind: 'fixed',
        title: 'Prism and Motion blur turn on at once on Windows',
        line: 'The window no longer stops for several seconds the first time either is turned on.',
        where: 'Camera › Prism, Motion blur',
      },
    ],
  },
  {
    version: '1.10.0',
    date: '2026-12-19',
    things: [
      { kind: 'new', module: 'blur', line: 'The picture blurred as it moves: straight, spun, zoomed or in waves, over every effect with the grain left sharp. A band, a spot or a selection can stay sharp.' },
      { kind: 'new', module: 'palette', line: 'The picture in a few colours, from 22 palettes or your own. Click a swatch to change it, or blend between the colours with Dither.' },
      {
        kind: 'new',
        title: 'Posts in the Library',
        line: 'A post takes photos from any set, in the order you put them. Drag photos onto it, export all of it at once, or send it to your phone.',
        where: 'Library › Posts',
      },
      {
        kind: 'new',
        title: 'Streak along a curve',
        line: 'Click points along a road or a river and the streak follows the curve, narrowing with it as it goes into the distance.',
        where: 'Effects › Streaks › Draw a curve',
      },
      {
        kind: 'new',
        title: "Recolour a Repeat's copies",
        line: 'Click a copy on the photo to give it a colour of its own, or run the copies from one colour to another, first to last.',
        where: 'Colour & tone › Recolour',
      },
      {
        kind: 'new',
        title: 'History kept with each photo',
        line: 'Every step you took on a photo is still there to undo or redo after you open it again, even after a restart.',
        where: 'History, on the left',
      },
      {
        kind: 'new',
        title: 'Keep gaps as copies resize',
        line: 'Copies that get smaller keep the same gap between them, instead of bunching up.',
        where: 'Effects › Repeat',
      },
      {
        kind: 'new',
        title: 'A light behind a Repeat or a streak',
        line: 'A light glows round every copy of a Repeat, or round a streak and its bars, not just the subject.',
        where: 'Glow › Lighting',
      },
      {
        kind: 'improved',
        title: 'Five kinds of dither',
        line: 'Stipple, Clumps, Ordered and more, each with its own look, in place of Dots and Pattern.',
        where: 'Film & texture › Dither',
      },
      {
        kind: 'improved',
        title: 'Halftone and riso in the picture’s own colours',
        line: 'A print in the photo’s own colours by default, with ink mottle and a slipped drum on riso.',
        where: 'Print › Halftone & riso',
      },
      {
        kind: 'improved',
        title: 'Collage like frames',
        line: 'Drag an image onto a gap to lay it in. Each piece has a colour to tint it toward, and keeps every gap when the photo is opened again.',
        where: 'Effects › Collage',
      },
      {
        kind: 'improved',
        title: 'Repeat is much quicker',
        line: 'Changing a Repeat updates the photo at once, even on large photos.',
        where: 'Effects › Repeat',
      },
      {
        kind: 'improved',
        title: 'Cleaner streak edges',
        line: 'No sky through a subject’s gaps or twigs, and thin parts like skis or poles keep their bars.',
        where: 'Effects › Streaks',
      },
      {
        kind: 'improved',
        title: 'Library sidebar',
        line: 'Edit and Export at the top, export settings like the editor’s, and photos moved or copied between sets by dragging.',
        where: 'Library',
      },
      {
        kind: 'improved',
        title: 'Edits look the same on your phone',
        line: 'Pixel sizes, crops and collage images go across, so a photo looks on the phone as it does here.',
        where: 'Library › Phone',
      },
      {
        kind: 'fixed',
        title: 'Crop rotation kept',
        line: 'A straightened photo no longer loses its angle when you switch to another photo and back.',
        where: 'Camera › Crop',
      },
      {
        kind: 'fixed',
        title: 'Thumbnails match the photo',
        line: 'Grain, dither and pixel art are as fine in the Library as on the photo itself.',
        where: 'Library',
      },
      {
        kind: 'fixed',
        title: 'No seams in large exports',
        line: 'Large exports with streaks no longer show a line between bands.',
        where: 'Export',
      },
    ],
  },
  {
    version: '1.9.1',
    date: '2026-12-07',
    things: [
      {
        kind: 'new',
        title: 'An icon for each of your groups',
        line: 'Pick one of the module pictures for a group, or keep its first letter. Long group names go onto two lines on the rail.',
        where: 'Right-click a group on the rail',
      },
      {
        kind: 'improved',
        title: 'Repeat is quicker to change',
        line: 'Changing how many copies there are, or moving them, updates the photo at once instead of after a second or more.',
        where: 'Effects › Repeat',
      },
      {
        kind: 'improved',
        title: "Repeat's copies stay in front of streaks",
        line: 'Streaks run behind the copies and no longer smear them.',
        where: 'Effects › Repeat',
      },
      {
        kind: 'improved',
        title: 'No freezes after an update on Windows',
        line: 'copyshop gets its graphics ready for next time only while you are away from it, instead of holding the window while you work.',
        where: 'Windows',
      },
      {
        kind: 'improved',
        title: 'Photos open sooner',
        line: 'A photo shows without waiting for its histogram, which on some Windows computers held it up for seconds.',
        where: 'Opening a photo',
      },
      {
        kind: 'fixed',
        title: 'Precise selection download',
        line: 'A dropped connection no longer stops the download: it carries on from where it was.',
        where: 'Settings › Selection',
      },
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-05',
    things: [
      { kind: 'new', module: 'stock', line: "A real film's colour response over the photo, with its own switch, mask and presets." },
      { kind: 'new', module: 'split', line: 'Colour on the dark and light tones, or from one side of the photo to the other, like a graduated filter.' },
      {
        kind: 'new',
        title: 'copyshop on your phone',
        line: "Link a phone shows a code to scan with the phone's camera (on a Mac, AirDrop sends it to your iPhone). Once linked, edits stay the same on both, and your license goes too.",
        where: 'Library › Link a phone, or Settings › Devices',
      },
      {
        kind: 'new',
        title: 'Glass as a pane in the scene',
        line: 'Glass stands in front of part of the photo, moved and sized on it, soft or sharp, with the subject kept in front.',
        where: 'Effects › Glass',
      },
      {
        kind: 'new',
        title: 'Light behind a subject',
        line: 'Click a building, a tree or a person: light glows round it from behind, and it goes a little darker against it.',
        where: 'Glow › Lighting',
      },
      {
        kind: 'new',
        title: 'Spread for radial streaks',
        line: 'A radial streak can fan out in one direction only: drag its arrow to aim it, and Spread sets how wide.',
        where: 'Effects › Streaks › Direction',
      },
      {
        kind: 'new',
        title: 'Repeat round a circle',
        line: 'Copies placed all the way round a point, turning with it, mirrored or in rings. Repeat also has styles: Stack, Shrink, Echo, Trail, Twist, Ghost, Wheel and Mirrored.',
        where: 'Effects › Repeat',
      },
      {
        kind: 'new',
        module: 'copy',
        line: 'A part of the photo moved, resized and copied by hand. Each copy has its own size, turn, flip, opacity and colour, and snaps to the photo’s edges. Copies stack front to back, and the selection itself can be moved, resized or taken out, its place filled.',
      },
      {
        kind: 'new',
        title: 'Repeat, set on the photo',
        line: 'Line, Grid, Path and Circle, each with its own handles. Hide the selection leaves only its copies, and Place by hand turns them into Copy, to move one by one.',
        where: 'Effects › Repeat',
      },
      { kind: 'new', title: 'Streaks off copies', line: "A subject streak can come off a repeat's copies of it too, each copy streaked as the subject is.", where: 'Streaks › Subject › Copies' },
      { kind: 'new', title: 'Lights show through streaks', line: "A photo's bright lights stay on top of a streak, their glow fading off it.", where: 'Streaks › Mask' },
      { kind: 'new', title: 'Streaks that fill their subject', line: "A subject streak can fill the selection itself, for when a thin edge won't select: select the sky instead.", where: 'Streaks › Fill' },
      {
        kind: 'improved',
        title: 'Settings, with tabs',
        line: 'Settings opens as a window with its tabs down the side; your license shows as a card, and its email can be changed there.',
        where: 'Settings',
      },
      { kind: 'improved', title: 'Export', line: 'Export is laid out in groups, with one Export button; Export as…, Open folder and Show last export are under it.' },
      { kind: 'improved', title: 'Library', line: 'Photos sit in even tiles with their names, and coming back from a photo no longer moves the grid.' },
      { kind: 'improved', title: 'Recipes', line: "A recipe's details open right under the one clicked." },
      {
        kind: 'improved',
        title: 'Mask keys',
        line: 'A key compares Brightness, Colour (any colour, more or less of it) or Local contrast, for wires and lattices against a sky as dark as them.',
        where: 'Masks › Tone key',
      },
      { kind: 'improved', title: 'Recolour', line: 'A recoloured part shows its colour as picked; choose Graded to let the look change it too.' },
      {
        kind: 'improved',
        title: 'One place for one colour',
        line: 'Change or grey one colour in Colour › Picked colours, or keep one colour in black and white with Black & white › Kept colours. Colour pop and the Kaleidoscope are retired; edits that use them still open.',
      },
      { kind: 'improved', title: 'Selections', line: 'A selection stays as it showed while picking, with no band of plain photo round a subject, and small subjects are kept.' },
      { kind: 'improved', title: 'Collage colours', line: "A piece's warmth and tint, and a gap's colour, set right on the photo.", where: 'Effects › Collage' },
      { kind: 'improved', title: 'Crop', line: 'The photo stays cropped while you select, brush or pick a colour, and leaks and bands stay where you put them.' },
      { kind: 'fixed', title: 'Undo after reopening', line: 'The first change after copyshop reopens on your last photo can be undone.' },
      { kind: 'fixed', title: 'Thumbnails with streaks', line: "Library and recipe thumbnails show a photo's streaks." },
      { kind: 'fixed', title: 'Pixel edge on rounded corners', line: 'The Pixel border edge follows rounded corners.', where: 'Border › Edge' },
    ],
  },
  {
    version: '1.8.1',
    date: '2026-12-01',
    things: [
      {
        kind: 'fixed',
        title: 'No more freezes on Windows while the look is prepared',
        line: 'On Windows computers, Border’s paper colours, Move it onto the palette, snapshots, the dropper and exports no longer freeze the app while the look is being prepared.',
      },
      {
        kind: 'improved',
        title: 'Photos show sooner on Windows',
        line: 'On Windows computers, the look is prepared in about 40% less time the first time copyshop opens a photo after an update.',
      },
    ],
  },
  {
    version: '1.8.0',
    date: '2026-11-29',
    things: [
      {
        kind: 'new',
        title: 'Submit several photos to the gallery',
        line: 'Choose up to 10 edited photos and send them with one credit. Add your own on getcopyshop.com/gallery opens the Library to choose them.',
        where: 'File › Submit to Gallery…, or select photos in the Library',
      },
    ],
  },
  {
    version: '1.7.1',
    date: '2026-11-29',
    things: [
      {
        kind: 'improved',
        title: 'Pixel border edge',
        line: 'The pixels fade out in an even dither, the same on every side, and line up with Pixel art’s blocks and the dither’s pixels. Pixel size starts at their size; Rough sets how far in it goes.',
        where: 'Border › Edge: Pixel',
      },
    ],
  },
  {
    version: '1.7.0',
    date: '2026-11-29',
    things: [
      { kind: 'new', title: '7-day free trial', line: 'Try everything in copyshop for 7 days before buying. When the trial ends, your photos and edits are all kept.', where: 'The first time copyshop opens' },
      { kind: 'new', title: 'Tutorials', line: 'How my photos were made, step by step, to follow along with your own. Open in copyshop opens a photo with its edit.', where: 'Help › Tutorials' },
      { kind: 'new', title: 'Pixel border edge', line: 'The photo breaks up into square pixels toward the paper. Irregularity sets their size.', where: 'Border › Edge' },
      { kind: 'improved', title: 'Clearer icons and menus', line: 'Icons from one set, close buttons centred, menus with their arrows in the middle, thinner scrollbars and a wider Settings window.' },
      { kind: 'fixed', title: 'Date stamp glow', line: 'Glow did nothing on the digital camera date stamp.', where: 'Date stamp › Glow' },
    ],
  },
  {
    version: '1.6.0',
    date: '2026-11-26',
    things: [
      { kind: 'new', module: 'surface', line: 'A slight texture over the whole print: paper, canvas, linen, watercolour, crumpled paper and more, or an image of your own.' },
      {
        kind: 'new',
        title: 'Picked colours',
        line: 'Pick a colour on the photo and keep it as it is, change it to another or make it grey, whatever the rest of the look does. A colour kept in black and white stays in colour.',
        where: 'Colour › Picked colours',
      },
      { kind: 'new', title: 'Pixel dither only where it blends', line: 'With Pixel dots, the pattern can be kept to where it blends two colours, without rows of lone dots or black dots in dark reds and blues.', where: 'Dither › Dots: Pixel' },
      { kind: 'improved', title: 'Dither has its own dots', line: 'Changing the grain no longer changes the dither’s pattern. Edits made before keep their dots as they were.', where: 'Dither' },
      { kind: 'improved', title: 'Brush a streak’s subject', line: 'A subject streak’s pencil has Brush in, Brush out and Select again, to fix its subject by hand.', where: 'Streaks › a subject streak’s pencil' },
      { kind: 'fixed', title: 'Brushing no longer freezes', line: 'Brushing in or out of a selection froze the app for a moment at every step.' },
      { kind: 'fixed', title: 'Circle streaks', line: 'A Circle streak no longer shows an arrow, side handles and angle sliders that did nothing.' },
      { kind: 'fixed', title: 'Long menus and names', line: 'Long menus scroll instead of their rows overlapping, and long control names show in full.' },
    ],
  },
  {
    version: '1.5.0',
    date: '2026-11-24',
    things: [
      {
        kind: 'new',
        title: 'Recipes come in palettes',
        line: 'Each recipe has a few palettes of its own under it: Stipple in Tide, Golden, Ember or Pale, Grit in Ice, Its colour, Rust or Smoke. A palette changes only the colours.',
        where: 'Recipes › the recipe in use',
      },
      { kind: 'improved', title: 'Stipple', line: 'Tide, Violet, Silver and Ember were one recipe in four colours. They are now Stipple, and Tide is its first palette.', where: 'Recipes' },
      { kind: 'new', title: 'Photocopy', line: 'A new recipe: one ink in a line screen on paper, with toner dust, in blue, black, red or green.', where: 'Recipes' },
      { kind: 'improved', title: 'Glow fits the photo', line: 'Glow is turned down on a photo that is mostly bright, like a white sky or snow, so it doesn’t wash out. A few lights in the dark keep all of it.', where: 'Glow › Fit to the photo' },
      { kind: 'new', title: 'Melt and Stripes', line: 'Two new bar styles for streaks, and each new streak’s bars come out a little different from the last.', where: 'Streaks › a streak’s Bars' },
    ],
  },
  {
    version: '1.4.1',
    date: '2026-11-23',
    things: [
      {
        kind: 'fixed',
        title: 'Saved photos keep .jpg on Windows',
        line: 'A name typed in the Save box without an extension saved a file Windows didn’t know was a photo, so Instagram and other pickers left it out. The extension is now added.',
      },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-11-23',
    things: [
      {
        kind: 'new',
        title: 'Precise subject selection',
        line: 'An optional download of two larger models that select a building, a person or a car with a cleaner edge: the selection sharpens a moment after you click, and its edge a few seconds later.',
        where: 'Settings › Selection',
        download: 'precise',
      },
      { kind: 'improved', title: 'Box it to keep the rest out', line: 'Dragging a box round a subject keeps out what is joined to it, like a wing off a tower; a streak’s subject can be boxed too.' },
      {
        kind: 'new',
        title: 'Submit to Gallery',
        line: 'Send a finished photo, credited to you, for the gallery on getcopyshop.com and copyshop’s Instagram. It is looked at first, and you get a link that takes it down.',
        where: 'File › Submit to Gallery…, or a photo’s menu in the Library',
      },
      { kind: 'new', title: 'Streak colours from a line', line: 'A streak can take its colours from a line you draw across the photo, instead of from its edge.', where: 'Streaks › a streak’s Carries › Sample line' },
      { kind: 'improved', title: 'Streak masks like every module’s', line: 'A streak’s Mask tab has Where it applies, as every module does: its own masks and the Masks list’s, inside or outside them.' },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-11-23',
    things: [
      { kind: 'new', module: 'recolour', line: 'Select parts of the photo and give each its own colour, keeping their light and shade, or keep a part as shot in a black and white photo.' },
      { kind: 'new', module: 'kaleido', line: 'The photo, or a part of it, copied round a point: mirrored or turned, in rings toward the middle, and masked to where it shows.' },
      { kind: 'new', title: 'Masks can key on a colour', line: 'Besides brightness and blue, a mask can keep what is like a colour you pick or take from the photo: a green tree, a red car.', where: 'Masks › a mask’s Follow photo › Compare' },
      { kind: 'new', title: 'Move the photo while you work', line: 'Hold Space and drag to move the photo whatever tool is out. On a trackpad, two fingers move it and a pinch zooms.', where: 'Settings › General, for the trackpad' },
      { kind: 'improved', title: 'Updates install themselves', line: 'A new version downloads in the background and is ready the next time you open copyshop, with nothing to click. You can turn this off.', where: 'Settings › General' },
      { kind: 'improved', title: 'See the photo while you select', line: 'Selecting or drawing a part for a module (a streak’s subject, what Repeat or the Kaleidoscope copies, a part to recolour) hides that module, so you see the photo itself.' },
    ],
  },
]

/** This copy's version, without a test build's +test.… (the build defines it; tests don't). */
const appVersion = () => (typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0').split('+')[0]

/** a > b, by version numbers (1.10.0 after 1.9.0). */
export function newer(a: string, b: string): boolean {
  const pa = a.split(/[.+-]/).map((x) => parseInt(x, 10) || 0)
  const pb = b.split(/[.+-]/).map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0)
  return false
}

/** Where a module is, as the panel names it: its category's page, then its name ("Effects › Kaleidoscope"). */
export const whereIs = (id: StackModuleId) => `${CATEGORY_BY_ID[MODULE_BY_ID[id].category].label} › ${MODULE_BY_ID[id].title}`

/** The version this copy last ran: a newer one now means it has just been updated. */
const lastVersionStore = persistedStore<string | null>('app.lastVersion', null)
/** The version updated from, kept until What's new has been seen: the releases after it are what's new. */
export const updatedFromStore = persistedStore<string | null>('app.updatedFrom', null)
/** The modules a New tag has been seen on (opened), so the tag goes. */
const seenStore = persistedStore<string[]>('app.newSeen', [])
/** The version updated from, for the New tags: kept after What's new itself is seen, until the next update. */
const taggedFrom = persistedStore<string | null>('app.newFrom', null)

/**
 * Notes, once per run, whether this run is the first of a new version. A
 * first run of the app at all (nothing stored) is not: everything is new to
 * a new user, and nothing is tagged.
 */
let noted = false
export function noteVersion(): void {
  if (noted) return
  noted = true
  const last = lastVersionStore.get()
  const now = appVersion()
  if (last && newer(now, last)) {
    updatedFromStore.set(last)
    taggedFrom.set(last)
    seenStore.set([])
  }
  if (last !== now) lastVersionStore.set(now)
}

/** The releases since the version updated from, newest first (none if not updated). */
export function releasesSince(from: string | null): Release[] {
  const now = appVersion()
  return from ? RELEASES.filter((r) => newer(r.version, from) && !newer(r.version, now)) : []
}

/** What's new is waiting to be seen: updated, and the releases since have something to say. */
export const useWhatsNewWaiting = (): boolean => releasesSince(useStore(updatedFromStore)).length > 0

/** What's new seen (opened, or put away): its button goes; the New tags stay until each module is opened. */
export const whatsNewSeen = () => updatedFromStore.set(null)

/** Whether a module wears a New tag: added since the version updated from, and not opened since. */
export function useIsNew(id: StackModuleId): boolean {
  const from = useStore(taggedFrom)
  const seen = useStore(seenStore)
  if (!from || seen.includes(id)) return false
  return releasesSince(from).some((r) => r.things.some((t) => t.module === id))
}

/** A module opened: its New tag goes. */
export function seenModule(id: StackModuleId): void {
  if (!seenStore.get().includes(id)) seenStore.set((s) => [...s, id])
}
