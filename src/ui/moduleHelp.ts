import type { StackModuleId } from './moduleCatalog'
import { keyWords } from '../platform/os'

/**
 * What each module does, for the ? in its header: a few plain sentences,
 * what it changes first, then how its on-photo parts are used. Every module
 * has one (the header shows it from here, not from the module's own code).
 */
export const MODULE_HELP: Record<StackModuleId, string[]> = {
  exposure: [
    "Corrects how bright the photo is: overall, its contrast, and its highlights and shadows on their own. Fine-tune has the whites and blacks.",
    'Auto reads the photo and sets them for you.',
  ],
  balance: [
    "Corrects the colour of the photo's own light: cooler or warmer, greener or more magenta, and how much colour it has.",
    'For a coloured look, use Colour; this puts the photo right first.',
  ],
  curve: [
    "Reshapes the photo's tones with a curve. Drag a point to bend it, click the line to add a point, double-click a point to take it away.",
    'Start from one of the ready-made curves if you like.',
  ],
  crop: [
    'Cuts the photo to an aspect ratio. It is cut before everything else, so the vignette, border and grain fit the crop.',
    'While Crop is open and you are working in it, the whole photo shows with the crop on it: drag inside to move it, a corner or side to size it. Enter, Done or a click outside Crop shows the cropped picture. All of it is one step to undo.',
  ],
  lens: [
    'What a camera lens does to a photo: bulges or pinches it, splits red and blue at the edges, softens the corners, glows round the highlights, or blurs above and below a sharp band (tilt-shift).',
    'Streaks, masks and lights bend with the distortion.',
  ],
  prism: [
    'Splits the colours apart, as light does through a prism or the edge of a glass held in front of the lens: red one way, blue the other, or a smooth rainbow between them.',
    'Straight splits the whole photo the same way; Radial splits out from the middle, none there and most at the corners. Only the light keeps the split to the bright parts and the fringes round them.',
  ],
  blur: [
    'Blurs the photo the way it moves with a slow shutter: Straight along one direction, Spin round a point, Zoom out from it, or Wave along a wavy line.',
    'Sharp sets where it stays sharp: a band or a spot round the point (drag the point on the photo), or an area you select, draw or paint. Inside and Outside swap which part blurs.',
  ],
  double: ['Blends a second photo over this one, as two exposures on one frame. Choose the photo, how it mixes in, and where it sits.'],
  stamp: ["Prints the photo's date in a corner, in the style of a point-and-shoot camera's display."],
  tone: [
    "The film's handling of light: film exposure up or down, fade the blacks, soften the highlights, darken the corners, and bring out detail with Clarity.",
  ],
  stock: ["Lays a real film's colour response over the photo, before the rest of the grade. Strength sets how much; Keep tones keeps the photo's own brightness and takes only the stock's colour."],
  pop: [
    'Picks out one colour: Vivid finds the photo\'s most vivid colour, or take one with the dropper. Change it to another colour, fade everything else, or both.',
    'Keep shields it from Colour\'s palette, so it stays itself while the palette recolours the rest.',
  ],
  split: [
    'Colour laid over parts of the photo. By tone tints the dark tones one colour and the light another. Across nudges the grade warmer or cooler, greener or more magenta, by a different amount at each end of a line: the sky a little cooler, the street a little warmer.',
    "For Across, drag the line on the photo: each end has its own Warmth and Tint, as Colour's Overall, blending between them. Both go over the rest of the grade, which stays as it is.",
  ],
  colour: [
    'Recolours the picture. A palette maps its tones to three colours; Overall then sets how much colour there is and how warm, on top of the palette.',
    "Palettes are built from each photo's own colours, so one comes out differently on every photo. Exact colours sets the palette's three colours by hand.",
    'Picked colours: click a colour on the photo and keep it as it is, change it to another, or grey it, whatever the rest of the look does.',
  ],
  light: [
    'A glow round the bright parts: halation, the warm red bleed of film, and bloom, a soft spread of light. The threshold sets how bright a part must be to glow.',
  ],
  edges: ['Light and contrast along edges: a glow on the dark side of an edge, and Crunch, which sharpens local contrast.'],
  solarize: ['Turns the brightest tones back toward dark, as film over-exposed in the darkroom does, and can draw halo lines along strong edges.'],
  lighting: [
    "Light drawn onto parts of the photo: a window's glow, sun on a wall, a colour cast on one side.",
    "Draw a light round where it falls, or click a subject for light from behind it. Each has a colour, strength, soft edge and the side it comes from; it adds light, or only colours what is there.",
  ],
  leaks: [
    "Light getting in at the frame's edges, and dark burns. Pick a style, then Shuffle for another like it.",
    'Place spots on photo to add your own. To light part of the photo on purpose, use Lighting.',
  ],
  mono: [
    'Black and white, as black-and-white film: a colour filter changes which colours come out light or dark, and a toner tints the print.',
    "Keep a colour: click one on the photo and it stays in colour while the rest goes black and white, as a red coat in a grey street. Kept colours are Colour's Picked colours, kept, so they show there too.",
  ],
  grain: ['Film grain over the picture, generated or from a scanned plate: its size, strength, and how it sits in the dark and light tones.'],
  dither: [
    'Breaks smooth gradients into bands whose edges dissolve into a stipple, as in pixel art.',
    "Between: Palette colours mixes its dots between the Palette module's colours instead of steps of brightness, with the same dots and settings.",
    'Click the photo to add a guide that moves the bands toward it (or away); drag it to move it, its ring to size it.',
  ],
  pixel: ['Makes the picture out of square blocks: the photo, grain and dither all on one grid. Keep lines leaves wires, branches and edges sharp through the blocks.'],
  palette: [
    "Puts the picture in a few colours: one of the palettes, the photo's own, or your own. To blend between them, set Dither's Colours to Palette: its dots, stipple or ordered, mix two palette colours where the picture is between them.",
    'Nearest colour gives each part the palette colour closest to its own. By brightness lays the palette over the tones, darkest to lightest, so any palette covers the whole photo.',
  ],
  streaks: [
    'Draw a shape on the photo and the photo smears through it, in bars.',
    'Click points round the area; Enter closes it, Esc cancels. Open a streak to set it; the pencil reshapes it on the photo.',
    "Where streaks overlap, the one higher in the list is in front, and dragging a name changes the order. Each streak's … menu has Duplicate, Copy and Paste settings, and Mask, which gives that streak its own mask. The Mask row at the bottom of Streaks masks every streak.",
  ],
  glass: ['The photo seen through textured glass: reeded ribs, cut facets or ripples. Its Mask row keeps it to part of the photo, or off a part, as any module’s does.'],
  collage: ['Lays your own images (skies, textures) into gaps found in the photo, such as the sky between buildings. Add images, then drag one onto a gap on the photo (onto a piece, it changes that piece’s image), or use Auto fill to lay them into many gaps at once. Click a piece to move, size or turn its image; Shift-click a gap to add it to the piece, Option-click to take one out.'],
  repeat: [
    'Copies a piece of the photo: on a grid out from it, along a path you draw, or all the way round a point. To move, resize and place copies one by one, use Copy.',
    'Make the piece here: select a subject, draw round it, or paint it. Then a style on Layout (Stack, Echo, Wheel…): point at one to see it on the photo, click to use it. The copies go in before every other effect, so colour and grain treat them like the rest of the picture.',
  ],
  copy: [
    'Moves, resizes and copies a part of the photo by hand. Select a subject, draw round it, or paint it.',
    'Click the selection or a copy to choose it, then drag it on the photo, or set its size, turn, flip, opacity and colour in the list. Add copy puts another next to the last. Taken out, the selection’s place is filled from the colours round it.',
    keyWords('To change several at once, Shift+click or Cmd+click them (on the photo or in the list), Shift-drag a box round them, or press Cmd+A for all: drag one to move them all, size or turn them together by their frame, and Delete takes them away.'),
    'A copy’s colour keeps its own light and shade, as a Color layer does. Copies go in before every other effect, so colour and grain treat them like the rest of the picture.',
  ],
  recolour: [
    'Gives parts of the photo a new colour. Select a part (click it, or drag a box round it) or draw round it: it takes a colour at once, and each new part the next one.',
    'Colour keeps the part’s own light and shade, so a grey building turned red is still lit as it was. Hue only turns the hue and keeps how much colour it has. As shot keeps the part as it was taken: Colour and Black & white leave it. Shows As picked does the same for a new colour, so it stays the colour you picked (a red building in a black and white photo); Graded lets the look grade it with the rest.',
    'The new colours go in before the look, so its tone and grain go over them too. While you select or draw a part, Recolour is hidden so you see the photo itself.',
  ],
  kaleido: [
    'Folds the whole photo round a point: a wedge of it, from the point out, copied all the way round. Angle picks which wedge.',
    'Mirror flips every other copy, so they meet edge to edge. Rings put it inside itself again, smaller and turned, toward the point. Move the point with Move centre.',
    'To copy one thing round a point instead, use Repeat’s Circle.',
  ],
  halftone: [
    'Prints the finished picture as ink on paper, over everything the colour modules made. Riso: three inks dot on dot, one drum slightly out of line, the ink uneven. Dots: a newspaper dot screen. Lines: a line screen in rough toner, as a photocopy.',
    'Its colours keeps the picture’s own colours, and Amount is how much of the printing shows. Two inks (riso) or One ink (dots, lines) prints in inks you pick instead, Amount mixing the print with the picture.',
  ],
  surface: ['What the print is on: paper, canvas, linen, crumpled paper, or an image of your own, over the whole print. Relief lights it as a raised surface.'],
  border: ['Paper round the photo, as on a print, with its own colour and texture. A deeper bottom edge gives an instant-film frame.'],
  dust: ['Dust, hairs and scratches on the film and the scanner glass, over everything.'],
  surge: ['Uneven development: bands where the developer worked harder, coarsening the grain and lifting the density a little.'],
}
