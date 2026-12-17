import { ChevronLeft, CircleHelp, PanelBottom, PanelLeft, PanelRight, RotateCcw, Settings, Sparkle, Wrench, X, Zap, ChevronDown, Plus, Send } from 'lucide-react'

/**
 * The app's standard icons, from Lucide (one set, the same strokes
 * throughout) at the size and weight of the editor's small controls. The
 * panel toggles are Lucide's frames with one edge marked, left and right
 * mirrored so they're told apart at a glance.
 */
const small = { size: 15, strokeWidth: 1.6, 'aria-hidden': true } as const

export const PanelLeftIcon = () => <PanelLeft {...small} />
export const PanelRightIcon = () => <PanelRight {...small} />
export const PanelBottomIcon = () => <PanelBottom {...small} />
export const HelpIcon = () => <CircleHelp {...small} />
export const SettingsIcon = () => <Settings {...small} />
export const RestoreIcon = () => <RotateCcw {...small} />
/** A close or remove button's ×: drawn, so it sits in the middle of its button (the × character sat low and thin). */
export const ChevronDownIcon = () => <ChevronDown size={12} strokeWidth={2} aria-hidden />
export const BackIcon = () => <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
export const PlusIcon = ({ size = 14 }: { size?: number }) => <Plus size={size} strokeWidth={1.8} aria-hidden />
export const SendIcon = () => <Send size={13} strokeWidth={1.8} aria-hidden />
export const CloseIcon = ({ size = 12 }: { size?: number }) => <X size={size} strokeWidth={2} aria-hidden />
/** What's new: something new, something better, something fixed. */
export const NewIcon = () => <Sparkle {...small} />
export const ImprovedIcon = () => <Zap {...small} />
export const FixedIcon = () => <Wrench {...small} />
