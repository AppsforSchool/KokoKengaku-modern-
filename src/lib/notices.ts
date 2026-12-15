import { useEffect, useRef } from 'react'
import { LIMITS } from '../../shared/limits'
import type { NoticeItem, NoticeListResult } from '../../shared/types'
import { useAuth } from '../auth/AuthProvider'
import { useViewAs } from '../features/viewAs/ViewAsProvider'
import { useDialog } from '../ui/DialogProvider'
import { apiFetch, postJson } from './api'
import { reloadLatest } from './reload'

// ★ お知らせ（管理者 → 利用者）の受信。ログイン後に、自動で確認して、未読があれば、アラートで一度だけ出す。
//   ・確認するタイミング：開いたとき／画面に戻ったとき／開いたままなら5分おき。
//   ・未読 ＝ createdAt > seenAt（Workerに記録された「ここまで見た」より新しいもの）。古い順に、1件ずつ出す。
//   ・アラートを閉じたあとに、「ここまで見た」を記録する（createdAt を、そのまま送る。端末の時計は、使わない）。
//   ・未読が多いときは、新しい方から最大5件だけ出す（古い分は、履歴だけに残る）。
//   ・「最新バージョンに更新」つきのお知らせは、確認の形で出す。「更新」を押したら、記録を済ませてから、開き直す。
//   ・管理者が「他のアカウントとして閲覧」している間は、確認も、記録も、しない。
//   ・通信できないときは、黙って、次の機会に回す（サイトの利用には、影響させない）。

type DialogApi = ReturnType<typeof useDialog>

/**
 * お知らせを、アラートで1件出す。自動表示と、一覧からの再表示の、両方で使う。
 * 通常は「閉じる」だけ。「最新バージョンに更新」つきは、確認の形（更新／閉じる）。
 * 戻り値：「最新バージョンに更新」が押されたとき true。
 */
export async function showNotice(dialog: DialogApi, n: NoticeItem): Promise<boolean> {
	const title = n.title || 'お知らせ'
	if (n.updateButton) {
		return dialog.confirm(n.text, { title, okText: '最新バージョンに更新', cancelText: '閉じる' })
	}
	await dialog.alert(n.text, { title, okText: '閉じる' })
	return false
}

let running = false

/** 別のダイアログが、すでに開いているか（開いていたら、それを上書きしないように、今回は見送る） */
const isDialogOpen = () => document.querySelector('#app-dialog-modal:not(.hidden)') !== null

async function checkNotices(dialog: DialogApi, isViewing: () => boolean): Promise<void> {
	if (running || isViewing()) return
	running = true
	try {
		const { items, seenAt } = await apiFetch<NoticeListResult>('/api/notices', { method: 'POST' })
		// items は、新しい順。未読の新しい方から最大N件を選び、古い順に並べ直す
		const unseen = items.filter((n) => !seenAt || n.createdAt > seenAt).slice(0, LIMITS.noticeAlertMax).reverse()

		for (const n of unseen) {
			if (isViewing() || isDialogOpen()) return
			const update = await showNotice(dialog, n)
			if (isViewing()) return // 閲覧が始まっていたら、記録しない
			try {
				await apiFetch('/api/notices/seen', postJson({ upTo: n.createdAt }))
			} catch {
				// 記録できなかったときは、次の機会に、もう一度出る（更新を押していても、そのまま続ける）
			}
			if (update) {
				await reloadLatest()
				return
			}
		}
	} catch {
		// 黙って、次の機会に回す
	} finally {
		running = false
	}
}

/** App に1回だけ置く。ログイン中、お知らせを確認して、アラートで出す。 */
export function useNoticeAlerts(): void {
	const { userId } = useAuth()
	const { viewAsUserId } = useViewAs()
	const { alert, confirm } = useDialog()

	// 閲覧中かどうかを、アラートの途中でも見られるようにしておく
	const viewingRef = useRef(false)
	viewingRef.current = !!viewAsUserId

	useEffect(() => {
		if (!userId || viewAsUserId) return
		const run = () => {
			if (document.visibilityState !== 'visible') return
			void checkNotices({ alert, confirm }, () => viewingRef.current)
		}
		run()
		document.addEventListener('visibilitychange', run)
		const timer = window.setInterval(run, LIMITS.noticeCheckIntervalMs)
		return () => {
			document.removeEventListener('visibilitychange', run)
			window.clearInterval(timer)
		}
	}, [userId, viewAsUserId, alert, confirm])
}
