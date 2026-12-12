// 画面（src/）と Worker（worker/）で、共通に使う型。

/** お知らせ（kk_notices/{id}）。書き込み・読み取りは、Workerだけ。 */
export type NoticeItem = {
	id: string
	title: string // 空のこともある
	text: string
	createdAt: string // ISO形式の日時
	updateButton?: boolean // true なら、「最新バージョンに更新」ボタンを付けて表示する
}

/** 受け取ったお知らせの一覧。seenAt は、自分が「見た」と記録した、いちばん新しいお知らせの日時（まだなら null） */
export type NoticeListResult = { items: NoticeItem[]; seenAt: string | null }

/** 管理者が見る、送信済みのお知らせ。audience が 'all' なら全員、'some' なら targetIds の人だけ */
export type SentNoticeItem = NoticeItem & { audience: 'all' | 'some'; targetIds: string[]; createdBy: string }
