import { useEffect, useState } from 'react'
import { Brush, FolderPlus, Music, Palette, Trash2, X } from 'lucide-react'
import * as DB from '../engine/storage'
import { useAssets, importAssets, refreshAssets, useAsset } from '../state/assets'
import { confirm, openDialog, set } from '../state/store'
import { pickFiles } from '../platform'
import { TEMPLATES, insertTemplate } from '../state/templates'
import { Btn, Button, Seg, useObjectUrl } from './kit'

function Item({ a }: { a: DB.Asset }) {
  const u = useObjectUrl(a.thumb)
  return <div className="asset" draggable onDragStart={e => e.dataTransfer.setData('text/asset', a.id)}><button type="button" onClick={() => void useAsset(a)} title={`Add ${a.name}`}>{u ? <img src={u} alt="" draggable={false} /> : a.kind === 'palette' ? <span className="mini-pal">{a.data.colors.slice(0, 8).map((c: string, i: number) => <i key={i} style={{ background: c }} />)}</span> : a.kind === 'brush' ? <Brush size={26} strokeWidth={1.5} /> : a.kind === 'audio' ? <Music size={26} strokeWidth={1.5} /> : <Palette size={26} strokeWidth={1.5} />}<span>{a.name}</span></button>
    <Btn icon={Trash2} label={`Remove ${a.name}`} size={14} onClick={() => confirm('Remove from library?', `"${a.name}" stays in projects that already use it.`, 'Remove', () => void DB.deleteAsset(a.id).then(refreshAssets))} /></div>
}
export function Library() {
  const list = useAssets(s => s.list), [tab, setTab] = useState<'art' | 'audio' | 'kit' | 'motion'>('art')
  useEffect(() => { void refreshAssets() }, [])
  const show = list.filter(a => tab === 'art' ? ['drawing', 'image', 'group'].includes(a.kind) : tab === 'audio' ? a.kind === 'audio' : ['palette', 'brush'].includes(a.kind))
  return <aside className="library" aria-label="Library"><header><b>Library</b><Btn icon={X} label="Close library" size={16} onClick={() => set({ library: false })} /></header>
    <Seg label="Library section" value={tab} options={[{ id: 'art', label: 'Art' }, { id: 'audio', label: 'Sound' }, { id: 'kit', label: 'Kits' }, { id: 'motion', label: 'Motion' }]} onChange={setTab} />
    {tab === 'motion' ? <div className="motion">{TEMPLATES.map(t => <button type="button" key={t.id} onClick={() => insertTemplate(t.id)}><b>{t.name}</b><small>{t.note}</small></button>)}<p className="hint">Each one is added as a group you can open and redraw.</p></div>
      : <>{tab !== 'kit' && <Button onClick={() => void pickFiles(tab === 'art' ? 'image/*' : 'audio/*,.mp3,.wav,.m4a,.aac').then(f => importAssets(f))}><FolderPlus size={15} /> Add files</Button>}
        {show.length ? <div className="assets">{show.map(a => <Item key={a.id} a={a} />)}</div> : <p className="empty">{tab === 'art' ? 'Nothing saved yet. Select a drawing, image or group and choose Save to library, or add picture files here.' : tab === 'audio' ? 'No sounds yet. Add files here, or save an audio clip from the timeline.' : 'Save your own brushes and palettes here to use them in other projects.'}</p>}</>}
    {tab === 'art' && <Button onClick={() => openDialog({ type: 'cutout', mediaId: '' })}>Magic Cut from a picture</Button>}</aside>
}
