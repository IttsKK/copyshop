import { useEffect, useRef, useState } from "react";
import { confirmWith, type PhotoFile } from "../platform/native";
import { unlinkPhone } from "../transfer/linkComputer";
import { CATEGORY_BY_ID, MODULE_BY_ID } from "./moduleCatalog";
import { ModuleGlyph } from "./ModuleGlyph";
import { PLACED, partsOf, type ClipPart, type EditClip } from "./editClip";
import { keyLabel } from "./shortcuts";
import { EXPORT_STATE_LABEL } from "./exportState";
import { GALLERY_MAX } from "./gallery";
import type { ExportState } from "../storage/exports";
import {
  MAX_POST,
  POST_SHAPES,
  type LibraryPost,
  type PostShape,
} from "../storage/libraryPosts";

interface Props {
  chosen: PhotoFile[];
  total: number;
  /** Photos here whose latest edit is not in their file yet. */
  changed: PhotoFile[];
  onSelectAll: () => void;
  onSelectNone: () => void;
  onSelectChanged: () => void;
  onView: () => void;
  onEdit: () => void;
  edited: (f: PhotoFile) => boolean;
  /** How each photo's edit stands against its file: what its dot in the grid means. */
  stateOf: (f: PhotoFile) => ExportState | null;
  onReveal: () => void;
  /** For one export saved in its photo's place: its original shown in the Finder. */
  onRevealOriginal: (() => void) | null;
  /** The one photo chosen, edited: its edit put on a better copy of it (LibraryView's Copy edit to another file…). */
  onReplace?: (() => void) | null;
  /** The copied edit (App's, the same as the editor's), and its parts chosen. */
  clip: EditClip | null;
  onClipParts: (parts: ClipPart[]) => void;
  onCopy: () => void;
  onPaste: () => void;
  recipes: { id: string; label: string }[];
  onRecipe: (id: string) => void;
  onExport: () => void;
  /** The Library's Phone: the chosen photos to a linked phone (`to`), or the Link a phone code. */
  onPhone?: (files: PhotoFile[], to?: string) => void;
  chosenFiles?: PhotoFile[];
  /** The linked phones, and which have copyshop open now. */
  phones?: { id: string; name: string }[];
  online?: string[];
  exporting: boolean;
  /** The edited photos selected sent for the gallery on getcopyshop.com (the Submit to Gallery window). */
  onSubmitGallery: (() => void) | null;
  undoLabel: string | null;
  onUndo: () => void;
  /** The other sets (folders) photos can be copied or moved into; and doing it (null: a new set). */
  sets?: { path: string; name: string }[];
  onToSet?: (dest: string | null, how: "copy" | "move") => void;
  /** In a set: its posts, a new one from the photos selected, or them added to one. */
  setPosts?: LibraryPost[];
  onNewPost?: () => void;
  onAddToPost?: (post: LibraryPost) => void;
  /** How a post is named in the list to add to: with its set when it is another's. */
  postLabel?: (post: LibraryPost) => string;
  /** Looking at a post: it, and changing it. */
  post?: LibraryPost | null;
  onPostChange?: (patch: Partial<LibraryPost>) => void;
  onTakeOut?: () => void;
  onExportPost?: () => void;
  onSendPost?: (phoneId: string) => void;
}

/** The post select's choice for a new post. */
const NEW_POST = "__new";

const partName = (p: ClipPart) =>
  p === "masks" ? "Masks" : MODULE_BY_ID[p].title;
const photos = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;

/**
 * The Library's sidebar: what to do with the photos selected, in the order
 * it is usually done. See or edit one; copy a photo's edit and paste the
 * parts of it you choose onto the rest (darktable's selective copy and
 * paste, ⌘C and ⌘V); give them a recipe; export them. The last change
 * made here can be taken back at the foot.
 */
/** What Copy edit to another file… does, for its tooltip in the Library's menu and sidebar. */
export const REPLACE_HINT =
  "Copies its edit onto another copy of this photo (larger, or the RAW) with everything in place, and opens it. This photo keeps its own edit.";

export function LibrarySide({
  chosen,
  total,
  changed,
  onSelectAll,
  onSelectNone,
  onSelectChanged,
  onView,
  onEdit,
  edited,
  stateOf,
  onReveal,
  onRevealOriginal,
  onReplace,
  clip,
  onClipParts,
  onCopy,
  onPaste,
  recipes,
  onRecipe,
  onExport,
  exporting,
  onSubmitGallery,
  onPhone,
  chosenFiles = [],
  phones = [],
  online = [],
  undoLabel,
  onUndo,
  sets,
  onToSet,
  setPosts = [],
  onNewPost,
  onAddToPost,
  postLabel = (p) => p.name,
  post,
  onPostChange,
  onTakeOut,
  onExportPost,
  onSendPost,
}: Props) {
  const n = chosen.length;
  const withEdits = chosen.filter(edited).length;
  const [recipe, setRecipe] = useState(recipes[0]?.id ?? "");
  // Where Copy and Move go: a set chosen, or '' for a new one.
  const [dest, setDest] = useState("");
  const destOk = !dest || !!sets?.some((x) => x.path === dest);
  const [addTo, setAddTo] = useState(NEW_POST);
  const parts = clip ? partsOf(clip.blend) : [];
  // What the dots in the grid mean, for the photos selected: in words, beside the same dot.
  const STATES: (ExportState | null)[] = [
    "unexported",
    "changed",
    "exported",
    null,
  ];
  const states = STATES.map((st) => ({
    st,
    count: chosen.filter((f) => stateOf(f) === st).length,
  })).filter((x) => x.count);
  const stateWords = (st: ExportState | null) =>
    st ? EXPORT_STATE_LABEL[st] : "not edited";
  const look = parts.filter((p) => !PLACED.includes(p));
  const placed = parts.filter((p) => PLACED.includes(p));
  const toggle = (p: ClipPart) =>
    clip &&
    onClipParts(
      clip.parts.includes(p)
        ? clip.parts.filter((x) => x !== p)
        : [...clip.parts, p],
    );
  const check = (p: ClipPart) => {
    const m = p === "masks" ? null : MODULE_BY_ID[p];
    return (
      <label key={p} className="ltools-part">
        <input
          type="checkbox"
          checked={!!clip?.parts.includes(p)}
          onChange={() => toggle(p)}
        />
        {m ? (
          <ModuleGlyph
            id={m.id}
            tint={CATEGORY_BY_ID[m.category].tint}
            size={13}
          />
        ) : (
          <span className="ltools-mask-mark" aria-hidden />
        )}
        <span>{partName(p)}</span>
      </label>
    );
  };

  const postTarget = setPosts.find((p) => p.id === addTo) ?? null;
  return (
    <aside className="ltools" aria-label="Selected photos">
      <section className="ltools-head">
        <div className="ltools-count">
          <span>
            {n ? `${photos(n)} of ${total}` : `None of ${total} selected`}
          </span>
        </div>
        <div className="ltools-pick" role="group" aria-label="Select">
          <button
            className="ltools-text"
            onClick={onSelectAll}
            title={`Select every photo here (${keyLabel("cmd+a")})`}
          >
            All
          </button>
          <button
            className="ltools-text"
            disabled={!n}
            onClick={onSelectNone}
            title="Select none (Esc)"
          >
            None
          </button>
          <button
            className="ltools-text"
            disabled={!changed.length}
            onClick={onSelectChanged}
            title="The photos whose latest edit is not in their file yet"
          >
            Changed{changed.length ? ` (${changed.length})` : ""}
          </button>
        </div>
        {n > 0 && (
          <ul className="ltools-states">
            {states.map(({ st, count }) => (
              <li key={st ?? "none"}>
                {st ? (
                  <i className={`library-dot ${st}`} aria-hidden />
                ) : (
                  <i className="ltools-nodot" aria-hidden />
                )}
                {n === 1
                  ? stateWords(st)[0].toUpperCase() + stateWords(st).slice(1)
                  : `${count} ${stateWords(st)}`}
              </li>
            ))}
          </ul>
        )}
        <div className="ltools-row">
          <button
            className="primary"
            disabled={n !== 1}
            onClick={onEdit}
            title={n > 1 ? "Select one photo to edit it" : "Edit it (Enter)"}
          >
            Edit
          </button>
          <button
            className="primary"
            disabled={!withEdits || exporting}
            onClick={onExport}
            title={
              n && !withEdits
                ? "None of these has an edit to export"
                : `${photos(withEdits)} with your export settings, each where Export saves it. Photos with no edit are left as they are.`
            }
          >
            {exporting ? "Exporting…" : "Export"}
          </button>
        </div>
        {undoLabel && (
          <button
            className="ltools-text ltools-undo"
            onClick={onUndo}
            title="Every photo it changed goes back"
          >
            Undo {undoLabel}
          </button>
        )}
      </section>

      <section>
        <h3>Photo</h3>
        <div className="ltools-acts">
          <button disabled={!n} onClick={onView} title="See it full screen">
            Full screen<kbd>F</kbd>
          </button>
          <button
            disabled={!n}
            onClick={onReveal}
            title="Show the file in the Finder"
          >
            Show in Finder
          </button>
          {onRevealOriginal && (
            <button
              onClick={onRevealOriginal}
              title="This file is an export of it; the original is in Originals beside it"
            >
              Show original in Finder
            </button>
          )}
          <button
            disabled={!onReplace}
            onClick={onReplace ?? undefined}
            title={
              onReplace
                ? REPLACE_HINT
                : `${REPLACE_HINT} Select one edited photo.`
            }
          >
            Copy edit to another file…
          </button>
        </div>
      </section>

      {post && onPostChange && (
        <section>
          <h3>Post</h3>
          <input
            className="ltools-wide ltools-name"
            aria-label="Post name"
            title="Its name, here and on your phone"
            defaultValue={post.name}
            key={post.id}
            onBlur={(e) =>
              e.target.value.trim() &&
              e.target.value.trim() !== post.name &&
              onPostChange({ name: e.target.value.trim() })
            }
            onKeyDown={(e) =>
              e.key === "Enter" && (e.target as HTMLInputElement).blur()
            }
          />
          <p
            className="ltools-note"
            title={`In its own order: drag a photo to move it. ${MAX_POST} at most.`}
          >{`${photos(post.items.length)} of ${MAX_POST}`}</p>
          <div
            className="ltools-shapes"
            role="radiogroup"
            aria-label="Post shape"
          >
            {([null, ...POST_SHAPES] as (PostShape | null)[]).map((sh) => (
              <button
                key={sh ?? "auto"}
                role="radio"
                aria-checked={(post.shape ?? null) === sh}
                className={(post.shape ?? null) === sh ? "on" : ""}
                title={
                  sh
                    ? `Each slide ${sh}`
                    : "The shape that suits its photos, picked on the phone"
                }
                onClick={() => onPostChange({ shape: sh ?? undefined })}
              >
                {sh ?? "Auto"}
              </button>
            ))}
          </div>
          <div className="ltools-row">
            <button
              disabled={!n || !onTakeOut}
              onClick={onTakeOut}
              title="The photos selected out of the post; they stay in the set"
            >
              Take out
            </button>
            <button
              disabled={!post.items.length || exporting || !onExportPost}
              onClick={onExportPost}
              title="Into a folder you choose, numbered in its order (01, 02…), each with its edit"
            >
              {exporting ? "Exporting…" : "Export post…"}
            </button>
          </div>
          {onSendPost &&
            phones.map((ph) => (
              <button
                key={ph.id}
                className="ltools-wide"
                disabled={!post.items.length}
                onClick={() => onSendPost(ph.id)}
                title={
                  online.includes(ph.id)
                    ? `It arrives as a post on your ${ph.name} now, with the photos' edits`
                    : `It arrives as a post when copyshop opens on your ${ph.name}`
                }
              >
                Send to {ph.name}
              </button>
            ))}
        </section>
      )}

      <section>
        <h3>Edit</h3>
        <div className="ltools-row">
          <button
            disabled={n !== 1 || !withEdits}
            onClick={onCopy}
            title={
              n !== 1
                ? "Select one photo to copy its edit"
                : !withEdits
                  ? "This photo has no edit yet"
                  : `Copy this photo’s edit (${keyLabel("cmd+c")})`
            }
          >
            Copy edit
          </button>
          <button
            disabled={!clip || !n || !clip.parts.length}
            onClick={onPaste}
            title={
              clip
                ? `Give the photos selected the parts chosen below (${keyLabel("cmd+v")}); the rest of each edit stays`
                : "Copy an edit first"
            }
          >
            Paste
          </button>
        </div>
        {clip && (
          <>
            <p className="ltools-note ltools-from">
              From <b>{clip.from}</b>
            </p>
            {look.length > 0 && (
              <div className="ltools-parts">
                <div className="ltools-parts-head">
                  <span>Look</span>
                  <span>
                    <button
                      className="ltools-text"
                      onClick={() =>
                        onClipParts([...new Set([...clip.parts, ...look])])
                      }
                    >
                      All
                    </button>
                    <button
                      className="ltools-text"
                      onClick={() =>
                        onClipParts(clip.parts.filter((p) => !look.includes(p)))
                      }
                    >
                      None
                    </button>
                  </span>
                </div>
                {look.map(check)}
              </div>
            )}
            {placed.length > 0 && (
              <div className="ltools-parts">
                <div
                  className="ltools-parts-head"
                  title="Where things are on that photo: chosen, they are put in the same places on these"
                >
                  <span>Placed on the photo</span>
                </div>
                {placed.map(check)}
              </div>
            )}
          </>
        )}
        <div className="ltools-field">
          <span>Recipe</span>
          <select
            value={recipe}
            aria-label="Recipe"
            onChange={(e) => setRecipe(e.target.value)}
          >
            {recipes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
          <button
            disabled={!n || !recipe}
            onClick={() => onRecipe(recipe)}
            title="The recipe on the photos selected; their crops, streaks and masks stay their own"
          >
            Apply
          </button>
        </div>
      </section>

      {((sets && onToSet) || (!post && onNewPost)) && (
        <section>
          <h3>Organize</h3>
          {sets && onToSet && (
            <div className="ltools-field">
              <span>Set</span>
              <select
                className="ltools-span"
                aria-label="Set to copy or move to"
                value={destOk ? dest : ""}
                onChange={(e) => setDest(e.target.value)}
              >
                <option value="">New set</option>
                {sets.map((x) => (
                  <option key={x.path} value={x.path} title={x.path}>
                    {x.name}
                  </option>
                ))}
              </select>
              <div className="ltools-row ltools-span">
                <button
                  disabled={!n}
                  onClick={() => onToSet(destOk && dest ? dest : null, "copy")}
                  title="A copy goes to that set, with the same edit; these stay where they are"
                >
                  Copy
                </button>
                <button
                  disabled={!n}
                  onClick={() => onToSet(destOk && dest ? dest : null, "move")}
                  title="They go to that set with their edits, and an export's original with it"
                >
                  Move
                </button>
              </div>
            </div>
          )}
          {!post && onNewPost && (
            <div className="ltools-field">
              <span>Post</span>
              <select
                aria-label="Post to add to"
                value={postTarget?.id ?? NEW_POST}
                onChange={(e) => setAddTo(e.target.value)}
              >
                <option value={NEW_POST}>New post</option>
                {setPosts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {postLabel(p)}
                  </option>
                ))}
              </select>
              <button
                disabled={!n || (!!postTarget && !onAddToPost)}
                onClick={() =>
                  postTarget ? onAddToPost?.(postTarget) : onNewPost()
                }
                title={
                  postTarget
                    ? "Added at its end"
                    : `The photos selected as a post of their own, in this order, to put in order, export or send to your phone (${MAX_POST} at most)`
                }
              >
                Add
              </button>
            </div>
          )}
        </section>
      )}

      {(onPhone || onSubmitGallery) && (
        <section>
          <h3>Share</h3>
          {onPhone &&
            phones.map((ph) => {
              const open = online.includes(ph.id);
              return (
                <div key={ph.id} className="lphone">
                  <span
                    className="lphone-name"
                    title={
                      open
                        ? `copyshop is open on your ${ph.name}`
                        : `copyshop isn't open on your ${ph.name}: what's sent arrives when it opens`
                    }
                  >
                    <i
                      className={`lphone-dot${open ? " on" : ""}`}
                      aria-hidden="true"
                    />
                    {ph.name}
                  </span>
                  <button
                    disabled={!n}
                    onClick={() => onPhone(chosenFiles, ph.id)}
                    title="With their edits; edits made on either afterwards stay the same on both"
                  >
                    Send
                  </button>
                  <PhoneMenu id={ph.id} name={ph.name} />
                </div>
              );
            })}
          <div className="ltools-acts">
            {onPhone && (
              <button
                onClick={() =>
                  onPhone(phones.length ? [] : n ? chosenFiles : [])
                }
                title="A code to scan with your phone's camera, which links copyshop there"
              >
                {phones.length || !n ? "Link a phone…" : "Send to phone…"}
              </button>
            )}
            {onSubmitGallery && (
              <button
                disabled={!withEdits}
                onClick={onSubmitGallery}
                title={
                  n && !withEdits
                    ? "None of these has an edit"
                    : `Send them with their edits for the gallery on getcopyshop.com, credited to you. ${GALLERY_MAX} at a time.`
                }
              >
                Submit to Gallery…
              </button>
            )}
          </div>
        </section>
      )}
    </aside>
  );
}

/**
 * A linked phone's own menu (its ⋯): Unlink, as Settings › Devices has it.
 * Photos and edits stop going between them; each keeps its license and what
 * it has.
 */
function PhoneMenu({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) =>
      !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  return (
    <div className="menu-anchor lphone-more" ref={ref}>
      <button
        className={`icon${open ? " on" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${name}: more`}
        title={`${name}: Unlink`}
        onClick={() => setOpen(!open)}
      >
        ⋯
      </button>
      {open && (
        <div className="menu lphone-menu" role="menu">
          <button
            role="menuitem"
            className="menu-item"
            title="Photos and edits stop going between them; each keeps its license and what it has"
            onClick={async () => {
              setOpen(false);
              if (
                !(await confirmWith(
                  `Unlink ${name}? Each keeps its license, photos and edits.`,
                ))
              )
                return;
              await unlinkPhone(id);
            }}
          >
            Unlink {name}…
          </button>
        </div>
      )}
    </div>
  );
}
