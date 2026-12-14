import { EditBox } from './EditBox'
import { AngleDial } from './AngleDial'
import { MAX_LIGHTS, type LightShape, type LightingParams } from '../engine/lighting'
import type { ColourChoice, MaskShape } from '../engine/types'
import { useState, type ReactNode } from 'react'
import { ModuleActions, Slider } from './controls'
import { ItemList } from './ItemList'
import { PickPanel, type PickingState } from './maskKinds'

interface Props {
  lighting: LightingParams
  hasImage: boolean
  /** Drawing a new light on the photo. */
  drawing: boolean
  onDraw: () => void
  /** The lights shown on the photo, to select, move and reshape. */
  editing: boolean
  onEdit: () => void
  selected: number | null
  onSelect: (index: number | null) => void
  /** `step` names the edit, so a slider's drag is one step to undo. */
  onChange: (index: number, patch: Partial<LightShape>, step: string) => void
  onRemove: (index: number) => void
  /** A copy of light `index`, next after it. */
  onDuplicate?: (index: number) => void
  /** A colour picker for a light's colour (the app's, with its palette and dropper). */
  colourField: (value: ColourChoice, onChange: (colour: ColourChoice) => void) => ReactNode
  /** The photo's masks, for a light to stay behind or glow round. */
  masks: MaskShape[]
  /** A light's subject that is another module's (a Repeat's piece, a streak's subject): its name, and opening it there. */
  builtFrom: (mask: string) => { name: string; module: string; open: () => void } | null
  /** The Repeats light `index`'s subject can be joined with (LightShape.withRepeats), and which are now. */
  joinable: (index: number) => { id: string; name: string; on: boolean }[]
  /** The masks that are Lighting's own: each a subject a light is behind. */
  ownMasks: string[]
  /** A new light behind a subject: the subject selected first. */
  /** Making a light behind a subject (SelectionMakers). */
  backlightMakers: ReactNode
  /** Selecting a subject now: its readings and Done. */
  pick: { view: PickingState; onReading: (r: number) => void; onDone: (keep: boolean) => void } | null
  /** Light `index`'s own subject: its edge, key and brush. */
  subjectSettings: (index: number) => ReactNode
  /** The open light's tab: its subject shows on the photo while its Subject tab is open. */
  onTab?: (tab: LightTab) => void
}

/** A light's tabs: how it looks; what hides it (a mask, the streaks); its subject, mask or shape, last. */
export type LightTab = 'light' | 'masking' | 'shape'

const css = (c: ColourChoice) => `rgb(${c.colour.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(',')})`

/**
 * Lighting: lights drawn onto parts of the photo. Each is a shape where the
 * light falls, its colour, how strong it is, how soft its edge, and the side
 * it comes from; it adds light, or only tints what is there.
 */
export function LightingPanel({ lighting, hasImage, drawing, onDraw, editing, onEdit, selected, onSelect, onChange, onRemove, onDuplicate, colourField, masks, builtFrom, joinable, ownMasks, backlightMakers, pick, subjectSettings, onTab }: Props) {
  const lights = lighting.lights
  const full = lights.length >= MAX_LIGHTS
  const [tab, setTabHere] = useState<LightTab>('light')
  const setTab = (t: LightTab) => {
    setTabHere(t)
    onTab?.(t)
  }
  return (
    <>
      <ModuleActions>
        <button className={drawing ? 'on' : ''} disabled={!hasImage || (!drawing && full)} title={full ? `Up to ${MAX_LIGHTS} lights` : 'Click round where the light falls on the photo'} onClick={onDraw}>
          Draw a light
        </button>
      </ModuleActions>
      <h3 className="streak-group" title="Light from behind a building, a tree or a person, glowing round its edge">
        Light behind a subject
      </h3>
      {backlightMakers}
      {pick && <PickPanel p={pick.view} onPickReading={pick.onReading} onPickDone={pick.onDone} />}
      <EditBox at="lighting" />
      <ItemList
        open={selected}
        onOpen={(i) => {
          // Open: its settings. Editing on the photo is the pencil's; closing stops it.
          onSelect(i)
          if (i === null && editing && !drawing) onEdit()
        }}
        empty={drawing ? undefined : 'No lights yet'}
        items={lights.map((l, i) => ({
          key: l.id,
          name: l.name,
          icon: <span className="light-swatch" style={{ background: css(l.colour) }} aria-hidden />,
          summary: l.mask && l.glow ? (ownMasks.includes(l.mask) ? 'Behind a subject' : builtFrom(l.mask) ? `Behind ${builtFrom(l.mask)!.name}` : `Round ${masks.find((m) => m.id === l.mask)?.name ?? 'a mask'}`) : l.mask ? 'From a mask' : l.mode === 'tint' ? 'Colour only' : `+${l.strength.toFixed(1)}`,
          on: l.enabled !== false,
          onToggle: () => onChange(i, { enabled: l.enabled === false }, `light${i}:enabled`),
          label: l.name,
          editing: editing && !drawing && selected === i,
          // A light from a mask has no shape of its own to edit on the photo.
          onEdit: l.mask ? undefined : () => {
            if (editing && !drawing && selected === i) onEdit()
            else {
              onSelect(i)
              if (!editing || drawing) onEdit()
            }
          },
          ...(onDuplicate ? { onDuplicate: () => onDuplicate(i), full: lights.length >= MAX_LIGHTS ? `Up to ${MAX_LIGHTS} lights` : undefined } : {}),
          onRemove: () => onRemove(i),
        }))}
      >
        {selected !== null && lights[selected] && (() => {
          const i = selected
          const l = lights[i]
          const set = (patch: Partial<LightShape>, key = Object.keys(patch).join(',')) => onChange(i, patch, `light${i}:${key}`)
          const own = !!l.mask && ownMasks.includes(l.mask)
          const built = l.mask ? builtFrom(l.mask) : null
          const glows = !!l.mask && l.glow !== undefined
          const darker = (
            <Slider
              label="Darker"
              title="How much darker the subject is made, as it is against a bright light behind it"
              value={l.shade ?? 0}
              def={0}
              min={0}
              max={1}
              step={0.01}
              format={(v) => (v > 0 ? `${Math.round(v * 100)}%` : 'Off')}
              onChange={(shade) => set({ shade })}
            />
          )
          const tabs: [LightTab, string][] = [
            ['light', 'Light'],
            ['masking', 'Masking'],
            ['shape', own || built ? 'Subject' : l.mask ? 'Mask' : 'Shape'],
          ]
          return (
            <>
              <EditBox at={`lighting/${l.id}`} />
              <div className="segmented streak-tabs light-tabs" role="tablist">
                {tabs.map(([id, label]) => (
                  <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
                    {label}
                  </button>
                ))}
              </div>
              {tab === 'light' && (
                <>
                  {colourField(l.colour, (colour) => set({ colour }))}
                  <div className="field valued">
                    <span title="Whether it adds light, or only colours what is there">Light</span>
                    <div className="segmented">
                      <button className={l.mode === 'add' ? 'on' : ''} title="Adds light in its colour, brightening what it falls on" onClick={() => set({ mode: 'add' })}>
                        Adds light
                      </button>
                      <button className={l.mode === 'tint' ? 'on' : ''} title="Only colours what it falls on, as bright as it was" onClick={() => set({ mode: 'tint' })}>
                        Colour only
                      </button>
                    </div>
                  </div>
                  <Slider
                    label="Strength"
                    title={l.mode === 'tint' ? 'How much it colours what it falls on' : 'How much light it adds'}
                    value={l.strength}
                    min={0}
                    max={l.mode === 'tint' ? 1 : 3}
                    step={0.01}
                    format={(v) => (l.mode === 'tint' ? `${Math.round(v * 100)}%` : v.toFixed(2))}
                    onChange={(strength) => set({ strength })}
                  />
                  {glows && (
                    <Slider
                      label="Reach"
                      title="How far out from the subject's edge the glow fades to nothing"
                      value={l.glow!}
                      // Track units: 0.2% to 50% on a square-root curve.
                      min={Math.sqrt(0.002 / 0.5)}
                      max={1}
                      step={(1 - Math.sqrt(0.002 / 0.5)) / 400}
                      toSlider={(v) => Math.sqrt(v / 0.5)}
                      fromSlider={(p) => Math.max(0.002, Math.round(p * p * 0.5 * 1000) / 1000)}
                      format={(v) => `${(v * 100).toFixed(1)}%`}
                      onChange={(glow) => set({ glow })}
                    />
                  )}
                  {glows && (
                    <Slider
                      // "All round", not "Even": Fades already reads Even at 0.
                      label="All round"
                      title="0: bigger parts glow more, small ends faintly. 100%: the same glow all round, head and legs too"
                      value={l.even ?? 0}
                      def={0}
                      min={0}
                      max={1}
                      step={0.01}
                      format={(v) => (v > 0 ? `${Math.round(v * 100)}%` : 'By size')}
                      onChange={(even) => set({ even })}
                    />
                  )}
                  <Slider
                    label="Fades"
                    title="Even all over, or fading across the shape away from the side the light comes from"
                    value={l.falloff}
                    min={0}
                    max={1}
                    step={0.01}
                    format={(v) => (v > 0 ? `${Math.round(v * 100)}%` : 'Even')}
                    onChange={(falloff) => set({ falloff })}
                  />
                  {l.falloff > 0 && (
                    <AngleDial
                      look="from"
                      label="Comes from"
                      title="The side the light comes from: brightest there, fading across the shape"
                      value={l.angle}
                      min={-180}
                      max={180}
                      zero={0}
                      onChange={(angle) => set({ angle })}
                    />
                  )}
                  <label className="field valued wide">
                    <span>Name</span>
                    <input type="text" aria-label="Name" value={l.name} maxLength={60} onChange={(e) => set({ name: e.target.value }, 'name')} />
                  </label>
                </>
              )}
              {tab === 'shape' && (
                <>
                  {/* A light behind a subject: its selection, brush and key, and how dark it goes. */}
                  {own && !pick && subjectSettings(i)}
                  {built && (
                    <div className="from-masks">
                      <span className="from-masks-name" title={`The light is behind ${built.name} as a whole; its selection is changed in ${built.module}`}>
                        From {built.module}: <b>{built.name}</b>
                      </span>
                      <div className="segmented">
                        <button title={`Open ${built.name} in ${built.module}`} onClick={built.open}>
                          Edit in {built.module}
                        </button>
                      </div>
                    </div>
                  )}
                  {glows && !own && !built && (
                    <label className="field valued wide" title="The mask the light comes from behind: it glows out from its edge">
                      <span>Round</span>
                      <select value={l.mask} onChange={(e) => set({ mask: e.target.value }, 'mask')}>
                        {!masks.some((m) => m.id === l.mask) && <option value={l.mask}>A removed mask</option>}
                        {masks.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {glows &&
                    (() => {
                      const join = joinable(i)
                      if (!join.length) return null
                      return (
                        <div className="light-join" role="group" aria-label="Together with">
                          <span className="light-join-label" title="Repeats joined to the subject as one object: each its piece and every copy, in front of the light, the glow going round all of it">
                            Together with
                          </span>
                          {join.map((r) => (
                            <label key={r.id} className="check-row" title={`${r.name}'s piece and every copy, part of what the light is behind`}>
                              <input
                                type="checkbox"
                                checked={r.on}
                                onChange={() => set({ withRepeats: join.filter((x) => (x.id === r.id ? !x.on : x.on)).map((x) => x.id) }, 'withRepeats')}
                              />
                              {r.name} and its copies
                            </label>
                          ))}
                        </div>
                      )
                    })()}
                  {l.mask && (
                    <Slider
                      label="Fill gaps"
                      title="Takes the subject as solid for the light: gaps in it up to this wide (glass railings, sky between balconies) are filled, so the light doesn't show through. The mask itself stays as it is."
                      value={l.fillGaps ?? 0}
                      def={0}
                      min={0}
                      max={1}
                      step={0.001}
                      toSlider={(v) => Math.sqrt(v / 0.1)}
                      fromSlider={(p) => Math.round(p * p * 0.1 * 1000) / 1000}
                      format={(v) => (v > 0 ? `${(v * 100).toFixed(1)}%` : 'Off')}
                      onChange={(fillGaps) => set({ fillGaps })}
                    />
                  )}
                  {glows && darker}
                  {l.mask && !l.glow && (
                    <Slider
                      label="Softness"
                      title="How softly its edge fades in and out, as a drawn light's does. Its mask stays as it is for anything else that uses it."
                      value={l.soft ?? 0}
                      def={0}
                      min={0}
                      max={1}
                      step={0.001}
                      toSlider={(v) => Math.sqrt(v / 0.3)}
                      fromSlider={(p) => Math.round(p * p * 0.3 * 1000) / 1000}
                      format={(v) => (v > 0 ? `${(v * 100).toFixed(1)}%` : 'As the mask')}
                      onChange={(soft) => set({ soft })}
                    />
                  )}
                  {!l.mask && (
                    <>
                      <Slider
                        label="Softness"
                        title="How softly its edge fades"
                        value={l.edge}
                        min={0}
                        max={1}
                        step={0.001}
                        toSlider={(v) => Math.sqrt(v / 0.3)}
                        fromSlider={(p) => Math.round(p * p * 0.3 * 1000) / 1000}
                        format={(v) => `${(v * 100).toFixed(1)}%`}
                        onChange={(edge) => set({ edge })}
                      />
                      <div className="field valued">
                        <span title="A smooth curve through its points, or straight lines between them">Shape</span>
                        <div className="segmented">
                          <button className={l.rounded ? 'on' : ''} onClick={() => set({ rounded: true })}>
                            Smooth
                          </button>
                          <button className={!l.rounded ? 'on' : ''} onClick={() => set({ rounded: false })}>
                            Straight
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}
              {tab === 'masking' && (
                <>
                  <label className="field valued wide" title="A mask the light stays behind, so what it covers (the building) is in front of it; or the only place it shows">
                    <span>Mask</span>
                    <select value={l.holdMask ?? ''} onChange={(e) => set({ holdMask: e.target.value || null }, 'holdMask')}>
                      <option value="">None</option>
                      {masks.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {l.holdMask && (
                    <div className="field valued">
                      <span />
                      <div className="segmented">
                        <button className={!l.holdInside ? 'on' : ''} title="The light stays behind what the mask covers" onClick={() => set({ holdInside: false })}>
                          Behind it
                        </button>
                        <button className={l.holdInside ? 'on' : ''} title="The light shows only inside the mask" onClick={() => set({ holdInside: true })}>
                          Only in it
                        </button>
                      </div>
                    </div>
                  )}
                  <label
                    className="check-row"
                    title={glows ? 'The streaks in front of it: its glow goes round their bars too' : 'The light shows only where there are no streaks, so the streaks are in front of it'}
                  >
                    <input type="checkbox" checked={!!l.behindStreaks} onChange={(e) => set({ behindStreaks: e.target.checked })} />
                    Behind the streaks
                  </label>
                </>
              )}
            </>
          )
        })()}
      </ItemList>
    </>
  )
}
