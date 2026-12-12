import { useEffect, useState } from 'react'
import { collection, db, getDocs } from '../../firebase'

// ★ 全ユーザーの一覧（番号 no の順）。お知らせの宛先を選ぶ画面と、送信済みの宛先の名前の表示に使う。
//   開くたびに取得する（ViewAsModal と同じ。users_random を読む）。

export interface NoticeUser {
	userId: string
	name: string
	imageUrl: string
	isActive: boolean
	no: number
}

export function useAllUsers(): { users: NoticeUser[] | null; error: string | null } {
	const [users, setUsers] = useState<NoticeUser[] | null>(null)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false
		void (async () => {
			try {
				const snapshot = await getDocs(collection(db, 'users_random'))
				if (cancelled) return
				const list: NoticeUser[] = snapshot.docs
					.map((d) => {
						const data = d.data() || {}
						return {
							userId: d.id,
							name: (data.name as string) || d.id,
							imageUrl: (data.imageUrl as string) || '',
							isActive: data.isActive !== false,
							no: typeof data.no === 'number' ? (data.no as number) : Infinity,
						}
					})
					.sort((a, b) => (a.no === b.no ? 0 : a.no < b.no ? -1 : 1))
				setUsers(list)
			} catch (e) {
				if (cancelled) return
				console.error('ユーザー一覧の取得エラー:', e)
				setError('ユーザー一覧を読み込めませんでした')
			}
		})()
		return () => {
			cancelled = true
		}
	}, [])

	return { users, error }
}
