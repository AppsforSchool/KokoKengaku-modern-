import { useState } from 'react'
import { useViewAs } from '../viewAs/ViewAsProvider'
import { useDialog } from '../../ui/DialogProvider'
import { NoticeListModal, NoticeSendModal, SentNoticesModal } from './NoticeModals'

// ★ ドロワーの「お知らせ」欄。
//   ・NoticeHistoryButton … 誰でも。自分が受け取ったお知らせの履歴（ドロワーの上の部分に置く）。他のアカウントとして閲覧中は、開けない。
//   ・NoticeAdminSection  … 管理者だけ。お知らせを送る／送信済みの一覧（ドロワーの下の、管理者の部分に置く）。
//   開くときは、ドロワーを閉じる（モーダルは、ページの枠に出る）。

export function NoticeHistoryButton({ closeDrawer }: { closeDrawer: () => void }) {
	const [open, setOpen] = useState(false)
	const { viewAsUserId } = useViewAs()
	const { alert } = useDialog()
	return (
		<>
			<button
				id="notice-history-button"
				className="normal-button"
				style={{ marginBottom: '1rem' }}
				onClick={() => {
					closeDrawer()
					// 他のアカウントとして閲覧している間は、受け取り側の一覧も、動かさない（その人の記録には、触れない）
					if (viewAsUserId) {
						void alert('他のアカウントとして閲覧している間は、お知らせの一覧は見られません。')
						return
					}
					setOpen(true)
				}}
			>
				お知らせ
			</button>
			{open && <NoticeListModal onClose={() => setOpen(false)} />}
		</>
	)
}

export function NoticeAdminSection({ closeDrawer }: { closeDrawer: () => void }) {
	const [open, setOpen] = useState<null | 'send' | 'sent'>(null)
	const openModal = (which: 'send' | 'sent') => {
		closeDrawer()
		setOpen(which)
	}
	return (
		<>
			<div className="drawer-section" id="notice-admin-section">
				<p className="title">お知らせの送信</p>
				<button id="notice-send-button" className="normal-button" onClick={() => openModal('send')}>
					お知らせを送る
				</button>
				<button id="notice-sent-button" className="normal-button" onClick={() => openModal('sent')}>
					送信済みのお知らせ
				</button>
			</div>
			{open === 'send' && <NoticeSendModal onClose={() => setOpen(null)} />}
			{open === 'sent' && <SentNoticesModal onClose={() => setOpen(null)} />}
		</>
	)
}
