// 「最新バージョンに更新」。本物の Ctrl+Shift+R は、ボタンから呼べないため、次で代用する：
//   ① Cache Storage を空にする  ② URL に ?r=現在時刻 を付けて開き直す（# 以降は、そのまま）
export async function reloadLatest(): Promise<void> {
	try {
		if ('caches' in window) {
			const keys = await caches.keys()
			await Promise.all(keys.map((k) => caches.delete(k)))
		}
	} catch {
		/* キャッシュを消せなくても、開き直しは行う */
	}
	const url = new URL(location.href)
	url.searchParams.set('r', String(Date.now()))
	location.replace(url.toString())
}
