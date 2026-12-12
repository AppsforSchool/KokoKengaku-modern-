// 画面（src/）と Worker（worker/）で、共通に使う上限値。

export const LIMITS = {
	// お知らせ（管理者 → 利用者）
	noticeTitleMaxChars: 30, // 件名（省略可）
	noticeMaxChars: 1000, // 本文
	noticeMaxTargets: 500, // 「選んだ人」に送るときの、人数の上限
	noticeListMax: 100, // 一覧（履歴）に出す件数
	noticeAlertMax: 5, // 一度に、アラートで出す件数の上限（それより古い未読は、履歴だけに残す）
	noticeCheckIntervalMs: 5 * 60 * 1000, // 画面を開いたままのとき、新しいお知らせを確認する間隔
} as const
