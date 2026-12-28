import type { Change, Kind } from '../../types'
import { NO_LIGHT } from './light'

// What new pictures start with. The page uses this too.

/** These belong to the photo they were chosen for. New photos start as they came, so no model runs before it is asked to. */
const OWN = new Set(['quality', 'background', 'border', 'border_color', 'round', ...Object.keys(NO_LIGHT)])
const part = (change: Change, own: boolean): Change => Object.fromEntries(Object.entries(change).filter(([k]) => OWN.has(k) === own))

/** The part of a change that new pictures start with too. */
export const lasting = (kind: Kind, change: Change): Change => (kind === 'sticker' ? change : part(change, false))
/** The part that is only for the photos it was chosen for. */
export const passing = (kind: Kind, change: Change): Change => (kind === 'sticker' ? {} : part(change, true))
