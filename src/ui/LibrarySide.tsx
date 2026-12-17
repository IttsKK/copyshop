import { useState, type ReactNode } from "react";
import type { PhotoFile } from "../platform/native";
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
  /** The export settings (LibraryExport), shown above Export. */
  exportSettings?: ReactNode;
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
  /** Looking at a post: it, and changing it. */
  post?: LibraryPost | null;
  onPostChange?: (patch: Partial<LibraryPost>) => void;
  onTakeOut?: () => void;
  /** Choosing photos to add to the post, in the order they go. */
  onAddPhotos?: () => void;
  /** Looking at a post: the whole post to a phone, and whether that phone has it as it is. */
  postSend?: {
    send: (phoneId: string) => void;
    label: (ph: { id: string; name: string }) => string;
    title: (ph: { id: string; name: string }) => string;
    sent: (phoneId: string) => boolean;
  };
}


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
  exportSettings,
  exporting,
  onSubmitGallery,
  onPhone,
  chosenFiles = [],
  phones = [],
  online = [],
  undoLabel,
  onUndo,
  post,
  onPostChange,
  onTakeOut,
  onAddPhotos,
  postSend,
}: Props) {
  const n = chosen.length;
  const withEdits = chosen.filter(edited).length;
  const [recipe, setRecipe] = useState(recipes[0]?.id ?? "");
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
          <button disabled={!n} onClick={onView} title="See it full screen (F)">
            Full screen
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
              disabled={!onAddPhotos}
              onClick={onAddPhotos}
              title={onAddPhotos ? "Choose photos to add, in the order they go, from any set" : `Full: ${MAX_POST} at most`}
            >
              Add photos…
            </button>
            <button
              disabled={!n || !onTakeOut}
              onClick={onTakeOut}
              title="The photos selected out of the post; they stay in their folders"
            >
              Take out
            </button>
          </div>
        </section>
      )}

      <section>
        <h3>Photo</h3>
        <div className="ltools-acts">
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

      <section>
        <h3>Export</h3>
        {exportSettings}
        <button
          className="primary ltools-wide ltools-export"
          disabled={exporting || (post ? !(n || total) : !withEdits)}
          onClick={onExport}
          title={
            post
              ? `Numbered in the post’s order (01, 02…), each with its edit${n ? "" : ". Select photos to export only those"}`
              : n && !withEdits
                ? "None of these has an edit to export"
                : "Photos with no edit are left as they are"
          }
        >
          {exporting
            ? "Exporting…"
            : post
              ? n
                ? `Export ${photos(n)}`
                : `Export all ${total}`
              : `Export${withEdits ? ` ${photos(withEdits)}` : ""}`}
        </button>
      </section>

      {(onPhone || onSubmitGallery) && (
        <section>
          <h3>Share</h3>
          {onPhone &&
            phones.map((ph) => {
              const open = online.includes(ph.id);
              const whole = !!postSend && !n;
              const sent = whole && postSend!.sent(ph.id);
              return (
                <button
                  key={ph.id}
                  className={`lphone-send${sent ? " sent" : ""}`}
                  disabled={whole ? !total : !n}
                  onClick={() =>
                    whole ? postSend!.send(ph.id) : onPhone(chosenFiles, ph.id)
                  }
                  title={
                    whole
                      ? postSend!.title(ph)
                      : `${open ? `copyshop is open on your ${ph.name}` : `copyshop isn't open on your ${ph.name}: they arrive when it opens`}. With their edits; edits made on either afterwards stay the same on both`
                  }
                >
                  <i
                    className={`lphone-dot${open ? " on" : ""}`}
                    aria-hidden="true"
                  />
                  <span>
                    {whole
                      ? postSend!.label(ph)
                      : n > 1 || postSend
                        ? `Send ${postSend ? photos(n) : n} to ${ph.name}`
                        : `Send to ${ph.name}`}
                  </span>
                </button>
              );
            })}
          <div className="ltools-acts">
            {onPhone && (
              <button
                onClick={() =>
                  onPhone(phones.length ? [] : n ? chosenFiles : [])
                }
                title="A code to scan with your phone's camera, which links copyshop there. Unlink in Settings › Devices"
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
