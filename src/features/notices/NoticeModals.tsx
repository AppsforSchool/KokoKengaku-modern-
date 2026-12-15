import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { LIMITS } from '../../../shared/limits'
import type { NoticeItem, NoticeListResult, SentNoticeItem } from '../../../shared/types'
import { Avatar } from '../../components/Avatar'
import { ApiError, apiFetch, postJson } from '../../lib/api'
import { showNotice } from '../../lib/notices'
import { reloadLatest } from '../../lib/reload'
import { useDialog } from '../../ui/DialogProvider'
import { useAllUsers } from './useAllUsers'

// ★ お知らせの画面部品：履歴（誰でも）／送る（管理者）／送信済みの一覧（管理者）。
//   ・モーダルは、ドロワーの外（ページの枠 .ui-page）に出す。ドロワーは transform を持つため、中に置くと、画面いっぱいに広がらないので。
//   ・見た目は、このサイトの既存のモーダル（.modal-overlay / .modal-content / .modal-header）に合わせ、追加分のCSSは styles/notices.css。

const fmt = (iso: string) => {
	const d = new Date(iso)
	if (Number.isNaN(d.getTime())) return ''
	return d.toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' })
}

function NoticeModal({ id, title, onClose, children }: { id: string; title: string; onClose?: () => void; children: ReactNode }) {
	const host = document.querySelector('.ui-page') ?? document.body
	return createPortal(
		<div id={id} className="modal-overlay notice-modal">
			<div className="modal-content">
				<div className="modal-header">
					<p className="title">{title}</p>
					{onClose && (
						<span className="close-button" onClick={onClose}>
							&times;
						</span>
					)}
				</div>
				<div className="notice-modal-body">{children}</div>
			</div>
		</div>,
		host,
	)
}

/** 送信済みの一覧の1件（件名・日時・本文。宛先などは extra で足す） */
function NoticeRow({ item, extra }: { item: NoticeItem; extra?: ReactNode }) {
	return (
		<div className="notice-row">
			<div className="notice-row-head">
				<b className="notice-row-title">{item.title || 'お知らせ'}</b>
				<span className="notice-muted">{fmt(item.createdAt)}</span>
			</div>
			<p className="notice-row-text">{item.text}</p>
			{extra}
		</div>
	)
}

/**
 * 過去のお知らせ（自分が受け取ったもの。新しい順、最大100件）。
 * 各行には、件名と日時だけを出す（本文は出さない）。行を押すと、アラートで、もう一度表示する。
 * ここから開き直しても、「見た」の記録は変えない。更新ボタンつきのものは、更新／閉じるの形で出る（更新を押すと、開き直す）。
 */
export function NoticeListModal({ onClose }: { onClose: () => void }) {
	const dialog = useDialog()
	const [items, setItems] = useState<NoticeItem[] | null>(null)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		apiFetch<NoticeListResult>('/api/notices', { method: 'POST' })
			.then((r) => setItems(r.items))
			.catch((e) => setError(e instanceof ApiError ? e.message : '読み込めませんでした'))
	}, [])

	const reopen = async (n: NoticeItem) => {
		if (await showNotice(dialog, n)) await reloadLatest()
	}

	return (
		<NoticeModal id="notice-list-modal" title="お知らせ" onClose={onClose}>
			{error && <p className="notice-error">{error}</p>}
			{!error && items === null && <p className="notice-muted">読み込み中...</p>}
			{items && items.length === 0 && <p className="notice-muted">お知らせは、まだありません。</p>}
			{items?.map((n) => (
				<button key={n.id} type="button" className="notice-list-row" onClick={() => void reopen(n)}>
					<b className="notice-row-title">{n.title || 'お知らせ'}</b>
					<span className="notice-muted">{fmt(n.createdAt)}</span>
				</button>
			))}
		</NoticeModal>
	)
}

/** お知らせを送る（管理者だけ）。全員／選んだ人（1人でも、何人でも）。 */
export function NoticeSendModal({ onClose }: { onClose: () => void }) {
	const dialog = useDialog()
	const { users, error: usersError } = useAllUsers()
	const [title, setTitle] = useState('')
	const [text, setText] = useState('')
	const [audience, setAudience] = useState<'all' | 'some'>('all')
	const [selected, setSelected] = useState<string[]>([])
	const [updateButton, setUpdateButton] = useState(false)
	const [query, setQuery] = useState('')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
	const tooMany = audience === 'some' && selected.length > LIMITS.noticeMaxTargets
	const canSend = !busy && text.trim() !== '' && (audience === 'all' || (selected.length > 0 && !tooMany))

	const lower = query.trim().toLowerCase()
	const filtered = (users ?? []).filter((u) => !lower || u.name.toLowerCase().includes(lower) || u.userId.toLowerCase().includes(lower))

	const send = async () => {
		const who = audience === 'all' ? '全員' : `選んだ${selected.length}人`
		if (!(await dialog.confirm(`${who}に、お知らせを送りますか？\n\n送ったあとは、取り消せません（送信済みの一覧から、削除はできます）。`, { okText: '送る' }))) return
		setBusy(true)
		setError(null)
		try {
			await apiFetch('/api/admin/notices/send', postJson({ title, text, audience, targetIds: audience === 'some' ? selected : [], updateButton }))
			onClose()
			await dialog.alert(`${who}に、送信しました。`)
		} catch (e) {
			setError(e instanceof ApiError ? e.message : '送信できませんでした')
			setBusy(false)
		}
	}

	return (
		<NoticeModal id="notice-send-modal" title="お知らせを送る" onClose={busy ? undefined : onClose}>
			<label className="notice-field">
				<span className="notice-label">件名（省略できます。{LIMITS.noticeTitleMaxChars}文字まで）</span>
				<input type="text" value={title} maxLength={LIMITS.noticeTitleMaxChars} onChange={(e) => setTitle(e.target.value)} disabled={busy} placeholder="例：メンテナンスのお知らせ" />
			</label>
			<label className="notice-field">
				<span className="notice-label">本文</span>
				<textarea rows={6} value={text} maxLength={LIMITS.noticeMaxChars} onChange={(e) => setText(e.target.value)} disabled={busy} />
				<span className="notice-muted">
					{text.length} / {LIMITS.noticeMaxChars}
				</span>
			</label>

			<label className="notice-check">
				<input type="checkbox" checked={updateButton} onChange={(e) => setUpdateButton(e.target.checked)} disabled={busy} />
				<span>「最新バージョンに更新」ボタンをつける</span>
			</label>

			<div className="notice-field">
				<span className="notice-label">送る相手</span>
				<label className="notice-check">
					<input type="radio" name="notice-audience" checked={audience === 'all'} onChange={() => setAudience('all')} disabled={busy} />
					<span>全員（これから参加する人にも、表示されます）</span>
				</label>
				<label className="notice-check">
					<input type="radio" name="notice-audience" checked={audience === 'some'} onChange={() => setAudience('some')} disabled={busy} />
					<span>選んだ人だけ（1人でも、何人でも）</span>
				</label>
			</div>

			{audience === 'some' && (
				<div className="notice-field">
					<input type="text" className="notice-search" placeholder="名前・IDで検索" value={query} onChange={(e) => setQuery(e.target.value)} disabled={busy} />
					<div className="notice-user-list">
						{usersError && <p className="notice-error">{usersError}</p>}
						{!usersError && users === null && <p className="notice-muted">読み込み中...</p>}
						{users && filtered.length === 0 && <p className="notice-muted">該当するユーザーがいません。</p>}
						{filtered.map((u) => (
							<label key={u.userId} className="notice-user-item">
								<input type="checkbox" checked={selected.includes(u.userId)} onChange={() => toggle(u.userId)} disabled={busy} />
								<Avatar name={u.name} size="small" imageUrl={u.imageUrl} />
								<span className="notice-user-name">{u.name}</span>
								<span className="notice-user-id">{u.userId + (u.isActive ? '' : '（停止中）')}</span>
							</label>
						))}
					</div>
					<p className="notice-selected-count">
						選んだ人：<b>{selected.length}人</b>
						{tooMany && <span className="notice-error">（{LIMITS.noticeMaxTargets}人までです）</span>}
					</p>
				</div>
			)}

			{error && <p className="notice-error">{error}</p>}
			<button className="notice-btn" onClick={() => void send()} disabled={!canSend}>
				{busy ? '送信中...' : '送信する'}
			</button>
		</NoticeModal>
	)
}

/** 送信済みのお知らせ（管理者だけ）。宛先の確認と、削除。 */
export function SentNoticesModal({ onClose }: { onClose: () => void }) {
	const dialog = useDialog()
	const [items, setItems] = useState<SentNoticeItem[] | null>(null)
	const [error, setError] = useState<string | null>(null)
	const { users } = useAllUsers()
	const nameOf = useMemo(() => new Map((users ?? []).map((u) => [u.userId, u.name])), [users])

	useEffect(() => {
		apiFetch<{ items: SentNoticeItem[] }>('/api/admin/notices', { method: 'POST' })
			.then((r) => setItems(r.items))
			.catch((e) => setError(e instanceof ApiError ? e.message : '読み込めませんでした'))
	}, [])

	const remove = async (n: SentNoticeItem) => {
		if (!(await dialog.confirm('このお知らせを削除しますか？\n受け取った人の履歴からも、消えます。', { danger: true, okText: '削除する' }))) return
		try {
			await apiFetch(`/api/admin/notices/${n.id}/delete`, { method: 'POST' })
			setItems((cur) => cur?.filter((x) => x.id !== n.id) ?? null)
		} catch (e) {
			await dialog.alert(e instanceof ApiError ? e.message : '削除できませんでした')
		}
	}

	const target = (n: SentNoticeItem) => (n.audience === 'all' ? '全員' : n.targetIds.map((id) => nameOf.get(id) ?? id).join('、') + `（${n.targetIds.length}人）`)

	return (
		<NoticeModal id="notice-sent-modal" title="送信済みのお知らせ" onClose={onClose}>
			{error && <p className="notice-error">{error}</p>}
			{!error && items === null && <p className="notice-muted">読み込み中...</p>}
			{items && items.length === 0 && <p className="notice-muted">まだ、送っていません。</p>}
			{items?.map((n) => (
				<NoticeRow
					key={n.id}
					item={n}
					extra={
						<>
							<p className="notice-muted">
								{n.updateButton ? '［更新ボタンつき］ ' : ''}宛先：{target(n)}
							</p>
							<button className="notice-btn small danger" onClick={() => void remove(n)}>
								削除
							</button>
						</>
					}
				/>
			))}
		</NoticeModal>
	)
}
