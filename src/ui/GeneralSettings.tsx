import { isMac, showInFilesLabel } from '../platform/os'
import { openUrl } from '../platform/native'
import { useEffect, useState } from 'react'
import { revealInFinder } from '../platform/native'
import { allowCrashReports, crashReportsAllowed } from '../platform/telemetry'
import { allowUsage, usageAllowed } from '../platform/usage'
import { APP_VERSION, autoUpdateStore, canUpdate, checkForUpdate, installUpdate, useUpdate } from '../platform/updates'
import { useStore } from './state/store'
import { diskFolder } from '../storage/disk'
import { libraryAvailable, loadRecent, onRecent, removeRecent } from '../storage/library'
import { LISTED_LOOKS, NONE_LOOK } from './looks'
import { BringInRow, desktopLicense } from './DesktopAppSettings'
import { delightStore, useDelight } from './moments'
import { launchStore, reduceMotionStore, singleModuleStore, startLookStore, trackpadScrollStore, useLaunch, useReduceMotion, useSingleModule, useStartLook, useTrackpadScroll } from './state/settings'
import { OFFICIAL } from '../platform/build'

interface Props {
  /** Link a phone: the code to scan (SendToPhoneDialog with no photos). Only in the app. */
  onIntro: () => void
  onReport: () => void
  onTour: () => void
  onStatus: (message: string) => void
  /** Every release's What's new. */
  onWhatsNew: () => void
}

/** Settings › General: what the app opens on, what a new photo starts with, and how it moves. */
export function GeneralSettings() {
  const app = libraryAvailable()
  const launch = useLaunch()
  const startLook = useStartLook()
  const singleModule = useSingleModule()
  const reduceMotion = useReduceMotion()
  const trackpadScroll = useTrackpadScroll()
  return (
    <section className="settings-section">
      {app && (
        <div className="settings-row">
          <span>On opening</span>
          <div className="segmented">
            <button className={launch === 'photo' ? 'on' : ''} onClick={() => launchStore.set('photo')}>
              Last photo
            </button>
            <button className={launch === 'library' ? 'on' : ''} onClick={() => launchStore.set('library')}>
              Library
            </button>
          </div>
        </div>
      )}
      <label className="settings-row">
        <span>New photos start with</span>
        <select value={startLook} onChange={(e) => startLookStore.set(e.target.value)}>
          {[NONE_LOOK, ...LISTED_LOOKS].map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <div className="settings-row" title="Over the photo. A pinch always zooms and a mouse wheel zooms; Space and drag, or the middle button, always moves the photo, whatever tool is out.">
        <span>Trackpad swipe</span>
        <div className="segmented">
          <button className={trackpadScroll === 'move' ? 'on' : ''} onClick={() => trackpadScrollStore.set('move')}>
            Moves
          </button>
          <button className={trackpadScroll === 'zoom' ? 'on' : ''} onClick={() => trackpadScrollStore.set('zoom')}>
            Zooms
          </button>
        </div>
      </div>
      <label className="check-row" title={`Opening a module folds the others. ${isMac() ? 'Option' : 'Alt'}-click a module to open it beside them.`}>
        <input type="checkbox" checked={singleModule} onChange={(e) => singleModuleStore.set(e.target.checked)} />
        One module open at a time
      </label>
      <label className="check-row">
        <input type="checkbox" checked={reduceMotion} onChange={(e) => reduceMotionStore.set(e.target.checked)} />
        Reduce motion
      </label>
    </section>
  )
}

/** Settings › Library (the app's): Recent, where its data is kept, and the browser's photo brought in. */
export function LibrarySettings({ onStatus }: Pick<Props, 'onStatus'>) {
  const [recent, setRecent] = useState(0)
  useEffect(() => {
    void loadRecent().then((list) => setRecent(list.length))
    return onRecent((list) => setRecent(list.length))
  }, [])
  return (
    <section className="settings-section">
      <div className="settings-row">
        <span>
          Recent <small className="muted">{recent ? `${recent} photo${recent === 1 ? '' : 's'}` : 'empty'}</small>
        </span>
        <button
          disabled={!recent}
          title="Empty the Recent list. The photos and their edits stay."
          onClick={async () => {
            for (const p of await loadRecent()) await removeRecent(p.path)
            onStatus('Recent is empty. The photos and their edits are still there.')
          }}
        >
          Clear
        </button>
      </div>
      <div className="settings-row" title="The folder copyshop keeps its edits, recipes and thumbnails in">
        <span>Edits and recipes</span>
        <button
          disabled={!diskFolder()}
          onClick={() => {
            const dir = diskFolder()
            if (dir) void revealInFinder(dir)
          }}
        >
          {showInFilesLabel()}
        </button>
      </div>
      {desktopLicense() && <BringInRow onStatus={onStatus} />}
    </section>
  )
}

/** Settings › About: the version and its updates, help, and what copyshop sends. */
export function AboutSettings({
  onIntro,
  onReport,
  onTour,
  onWhatsNew,
  timelapse,
  onTimelapse,
}: Omit<Props, 'onStatus'> & {
  /** Timelapse recording on: its own tab in Settings. */
  timelapse: boolean
  onTimelapse: (on: boolean) => void
}) {
  const autoUpdate = useStore(autoUpdateStore)
  const [crashReports, setCrashReports] = useState(crashReportsAllowed)
  const [usage, setUsage] = useState(usageAllowed)
  const update = useUpdate()
  const delight = useDelight()
  const version = APP_VERSION.split('+')[0]
  const state =
    update.kind === 'checking'
      ? 'Checking…'
      : update.kind === 'none'
        ? 'Up to date'
        : update.kind === 'available'
          ? `${update.version} is out`
          : update.kind === 'downloading'
            ? `Downloading ${update.version}…`
            : update.kind === 'ready'
              ? `${update.version} opens next time`
              : update.kind === 'installing'
                ? 'Updating…'
                : update.kind === 'failed'
                  ? update.message
                  : ''
  return (
    <>
      <section className="settings-section">
        <div className="settings-row">
          <span>
            copyshop {version} {canUpdate() && state ? <small className="muted">{state}</small> : null}
          </span>
          <span className="settings-value-row">
            <button onClick={onWhatsNew}>What’s new</button>
            {canUpdate() &&
              (update.kind === 'available' || update.kind === 'ready' ? (
                <button className="primary" onClick={() => void installUpdate()}>
                  {update.kind === 'ready' ? 'Restart to update' : 'Update'}
                </button>
              ) : (
                <button disabled={update.kind === 'checking' || update.kind === 'downloading' || update.kind === 'installing'} onClick={() => void checkForUpdate(true)}>
                  Check for updates
                </button>
              ))}
          </span>
        </div>
        {canUpdate() && (
          <label className="check-row" title="New versions download in the background and are put in place by themselves, so copyshop opens as the new version next time. Off, the top bar offers each one and nothing is downloaded until you click.">
            <input type="checkbox" checked={autoUpdate} onChange={(e) => autoUpdateStore.set(e.target.checked)} />
            Update automatically
          </label>
        )}
      </section>
      <section className="settings-section">
        <div className="settings-head">
          <h3>Help</h3>
        </div>
        <div className="settings-row">
          <span>How copyshop works</span>
          <span className="settings-value-row">
            <button onClick={onIntro}>Show</button>
            <button onClick={onTour}>Tour</button>
          </span>
        </div>
        <div className="settings-row">
          <span>Report a problem</span>
          <button onClick={onReport}>Report…</button>
        </div>
        <div className="settings-row">
          <span>Request a feature</span>
          <button onClick={() => void openUrl(`https://getcopyshop.com/request?from=app&v=${encodeURIComponent(APP_VERSION)}`)}>Request…</button>
        </div>
      </section>
      <section className="settings-section">
        <div className="settings-head">
          <h3>Advanced</h3>
        </div>
        <div className="settings-row" title="Trying out: what happens when an export finishes, a recipe goes on and photos come in. Off with Reduce motion.">
          <span>Finishing touches</span>
          <div className="segmented">
            {(['off', 'safe', 'bold', 'wild'] as const).map((l) => (
              <button key={l} className={delight === l ? 'on' : ''} onClick={() => delightStore.set(l)}>
                {l === 'off' ? 'Off' : l === 'safe' ? 'Subtle' : l === 'bold' ? 'Bold' : 'Wild'}
              </button>
            ))}
          </div>
        </div>
        <label className="check-row" title="Records each photo's edit as you work, to play back or make into a video. Its settings get a tab of their own.">
          <input type="checkbox" checked={timelapse} onChange={(e) => onTimelapse(e.target.checked)} />
          Timelapse
        </label>
      </section>
      {/* A build from the source sends nothing, so it has nothing to switch (platform/build.ts). */}
      {OFFICIAL ? (
        <section className="settings-section">
          <div className="settings-head">
            <h3>Privacy</h3>
            <button className="link" onClick={() => void openUrl('https://getcopyshop.com/privacy')}>
              What’s sent
            </button>
          </div>
          <label className="check-row" title="When the app hits an error, what went wrong and where in the app's code is sent so it can be fixed. Never your photos, file names or folders.">
            <input
              type="checkbox"
              checked={crashReports}
              onChange={(e) => {
                allowCrashReports(e.target.checked)
                setCrashReports(e.target.checked)
              }}
            />
            Crash reports
          </label>
          <label className="check-row" title="Which tools and presets get used, so the useful parts can get better. Never your photos, file names, folders or anything you type.">
            <input
              type="checkbox"
              checked={usage}
              onChange={(e) => {
                allowUsage(e.target.checked)
                setUsage(e.target.checked)
              }}
            />
            Usage data
          </label>
          <p className="settings-note">Never your photos or file names</p>
        </section>
      ) : (
        <p className="settings-note">Built from source: it sends nothing and doesn’t check for updates.</p>
      )}
    </>
  )
}
