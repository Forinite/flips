import { Clip, Track } from '../engine/types'
import { findClip } from '../engine/doc'
import * as E from '../state/editor'
import { MenuItem, get, openDialog, set, confirm } from '../state/store'
import { keyLabel } from '../state/shortcuts'
import { saveClipAsset } from '../state/assets'

const sep: MenuItem = { label: '', sep: true }
const ask = (title: string, value: string, run: (v: string) => void, label = 'Name', ok = 'Rename') => openDialog({ type: 'prompt', title, label, value, ok, run })
export const askNumber = (title: string, label: string, value: number, run: (n: number) => void) => ask(title, String(value), v => { const n = parseFloat(v); if (n > 0) run(n) }, label, 'Apply')
export const deleteSelection = () => {
  const big = get().selClips.map(i => findClip(E.comp(), i)?.clip).filter(c => c?.kind === 'group').some(c => E.project().comps[c!.compId!].tracks.reduce((n, t) => n + t.clips.length, 0) > 1)
  if (big) confirm('Delete this group?', 'Everything inside it goes too. You can undo this.', 'Delete group', E.deleteFrames); else E.deleteFrames()
}

export function clipMenu(c: Clip): MenuItem[] {
  const many = get().selClips.length > 1, f = get().frame, inside = f > c.start && f < c.start + c.dur
  const common: MenuItem[] = [
    { label: 'Copy', keys: keyLabel('copy'), run: () => void E.copy() }, { label: 'Paste', keys: keyLabel('paste'), run: () => void E.paste(), disabled: !E.hasClipboard() },
    { label: 'Duplicate', keys: keyLabel('duplicate'), run: () => E.duplicateFrames() },
  ]
  const del: MenuItem = { label: 'Delete', keys: keyLabel('delete'), danger: true, run: deleteSelection }
  if (many) return [...common, { label: 'Group', keys: keyLabel('group'), run: E.groupSelection }, sep, del]
  const split: MenuItem = { label: 'Split at playhead', keys: keyLabel('split'), disabled: !inside, run: () => E.splitAt([c.id]) }
  const trims: MenuItem[] = [{ label: 'Trim start to playhead', disabled: !inside, run: () => E.trimTo('start') }, { label: 'Trim end to playhead', disabled: !inside, run: () => E.trimTo('end') }]
  const hide: MenuItem = { label: c.hidden ? 'Show' : 'Hide', run: () => E.setClip(c.id, { hidden: !c.hidden }, c.hidden ? 'Show clip' : 'Hide clip') }
  const mute: MenuItem = { label: c.muted ? 'Unmute' : 'Mute', run: () => E.setClip(c.id, { muted: !c.muted }, c.muted ? 'Unmute' : 'Mute') }
  const dur: MenuItem = { label: 'Set duration…', run: () => askNumber('Set duration', 'Length in frames', c.dur, n => E.setHold(c.id, n)) }
  const keep: MenuItem = { label: 'Save to library', run: () => void saveClipAsset(c) }
  switch (c.kind) {
    case 'cel': return [...common, { label: 'Reuse drawing (linked copy)', run: () => E.duplicateFrames(true) }, ...(E.isLinked(c) ? [{ label: 'Make drawing unique', run: () => E.unlinkCel(c.id) }] : []), sep, { label: 'Insert frame before', run: () => E.addFrame('before') }, { label: 'Insert frame after', keys: keyLabel('addFrame'), run: () => E.addFrame() }, { label: 'Extend by one frame', keys: keyLabel('holdMore'), run: () => E.hold(1) }, { label: 'Shorten by one frame', keys: keyLabel('holdLess'), run: () => E.hold(-1), disabled: c.dur < 2 }, dur, split, sep, { label: 'Group', keys: keyLabel('group'), run: E.groupSelection }, hide, { label: 'Clear drawing', run: () => void E.clearFrame() }, keep, sep, del]
    case 'group': return [
      { label: 'Open group', run: () => E.openGroup(c.id) }, { label: 'Rename…', run: () => ask('Rename group', E.project().comps[c.compId!].name, v => E.renameGroup(c.compId!, v)) }, ...common, { label: 'Reuse as linked copy', run: () => E.duplicateFrames(true) }, sep,
      { label: 'Loop', checked: c.loop === 'loop', run: () => E.setClip(c.id, { loop: c.loop === 'loop' ? 'none' : 'loop' }, 'Change looping') }, { label: 'Repeat…', run: () => askNumber('Repeat group', 'Number of times', 2, n => E.repeatGroup(c.id, Math.round(n))) }, dur, split, ...trims, sep,
      hide, mute, { label: 'Convert to drawings', run: () => void E.bakeTransform(c.id) }, keep, { label: 'Ungroup', keys: keyLabel('ungroup'), run: () => E.ungroup(c.id) }, sep, del]
    case 'audio': return [...common, sep, split, ...trims, sep, { label: 'Adjust volume…', run: () => askNumber('Adjust volume', 'Volume in percent (100 is unchanged)', Math.round(c.volume * 100), n => E.setClip(c.id, { volume: Math.min(3, n / 100) }, 'Change volume')) }, mute, keep, sep, del]
    case 'video': return [...common, sep, split, ...trims, sep, hide, mute, { label: 'Convert to drawings', run: () => void E.bakeTransform(c.id) }, sep, del]
    case 'image': return [...common, dur, split, sep, { label: 'Magic Cut…', run: () => openDialog({ type: 'cutout', mediaId: c.mediaId! }) }, { label: 'Convert to drawing', run: () => void E.bakeTransform(c.id) }, hide, keep, sep, del]
    case 'text': return [{ label: 'Edit text', run: () => set({ tool: 'move', textEdit: c.id, focus: 'clip', selClips: [c.id] }) }, ...common, dur, split, sep, { label: 'Convert to drawing', run: () => void E.bakeTransform(c.id) }, hide, sep, del]
  }
}
export function emptyMenu(): MenuItem[] {
  return [{ label: 'Add frame', keys: keyLabel('addFrame'), run: () => E.addFrame() }, { label: 'Paste', keys: keyLabel('paste'), disabled: !E.hasClipboard(), run: () => void E.paste() }, sep,
    { label: 'Start playback range here', run: () => set(s => ({ range: [s.frame, Math.max(s.frame + 1, s.range?.[1] ?? E.length())] })) }, { label: 'End playback range here', run: () => set(s => ({ range: [Math.min(s.frame, s.range?.[0] ?? 0), s.frame + 1] })) }, { label: 'Clear playback range', disabled: !get().range, run: () => set({ range: null }) }]
}
export function frameMenu(): MenuItem[] {
  return [{ label: 'Duplicate', keys: keyLabel('duplicate'), run: () => E.duplicateFrames() }, { label: 'Copy', keys: keyLabel('copy'), run: () => void E.copy() }, { label: 'Paste', keys: keyLabel('paste'), disabled: !E.hasClipboard(), run: () => void E.paste() }, sep,
    { label: 'Insert frame before', run: () => E.addFrame('before') }, { label: 'Insert frame after', keys: keyLabel('addFrame'), run: () => E.addFrame() }, { label: 'Extend duration', keys: keyLabel('holdMore'), run: () => E.hold(1) }, { label: 'Shorten duration', keys: keyLabel('holdLess'), run: () => E.hold(-1) }, sep, { label: 'Clear drawing', run: () => void E.clearFrame() }, { label: 'Delete', keys: keyLabel('delete'), danger: true, run: E.deleteFrames }]
}
export function layerMenu(t: Track): MenuItem[] {
  const sel = get().selTracks.includes(t.id) ? get().selTracks : [t.id], n = sel.length > 1
  return [{ label: 'Rename…', disabled: n, run: () => ask('Rename layer', t.name, v => v.trim() && E.setTrack(t.id, { name: v.trim() }, 'Rename layer')) }, { label: n ? 'Duplicate layers' : 'Duplicate', run: () => E.duplicateTracks(sel) }, sep,
    { label: t.locked ? 'Unlock' : 'Lock', run: () => E.setTrack(t.id, { locked: !t.locked }, t.locked ? 'Unlock layer' : 'Lock layer') },
    ...(t.kind !== 'audio' ? [{ label: t.visible ? 'Hide' : 'Show', run: () => E.setTrack(t.id, { visible: !t.visible }, t.visible ? 'Hide layer' : 'Show layer') }] : [{ label: t.muted ? 'Unmute' : 'Mute', run: () => E.setTrack(t.id, { muted: !t.muted }, t.muted ? 'Unmute' : 'Mute') }]),
    ...(t.kind !== 'audio' ? [{ label: 'Keep last drawing until the end', checked: t.holdLast, run: () => E.setTrack(t.id, { holdLast: !t.holdLast }, 'Change hold') }, sep, { label: n ? 'Merge layers' : 'Merge down', keys: keyLabel('merge'), run: () => void E.mergeTracks(sel) }] : []),
    { label: n ? 'Group layers' : 'Group', keys: keyLabel('group'), run: () => { set({ selTracks: sel, selClips: [], focus: 'track' }); E.groupSelection() } }, sep, { label: n ? 'Delete layers' : 'Delete', danger: true, run: () => E.removeTracks(sel) }]
}
