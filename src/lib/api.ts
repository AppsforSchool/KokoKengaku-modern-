import { auth } from '../firebase'

// ★ 高校見学専用のWorker（kokokengaku-api）を呼ぶ。いまの窓口は、「お知らせ」だけ。
//   ・ログイン中のFirebaseのIDトークンを付けて送る（Worker側で検証し、ユーザーIDは、そこから決める）。
//   ・別のWorkerで試したいときは、環境変数 VITE_API_BASE（例：http://localhost:8787）で、向き先を変えられる。

export const API_BASE: string = import.meta.env.VITE_API_BASE || 'https://kokokengaku-api.sugaku496.workers.dev'

const TIMEOUT_MS = 20_000

export class ApiError extends Error {
	status: number
	code: string
	constructor(status: number, message: string, code = '') {
		super(message)
		this.name = 'ApiError'
		this.status = status
		this.code = code
	}
}

export async function apiFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
	const user = auth.currentUser
	if (!user) throw new ApiError(401, 'ログインが必要です', 'unauthorized')
	const token = await user.getIdToken()

	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
	let res: Response
	try {
		res = await fetch(API_BASE + path, {
			...init,
			headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
			signal: controller.signal,
		})
	} catch (e) {
		throw new ApiError(0, e instanceof DOMException && e.name === 'AbortError' ? '通信に時間がかかりすぎました' : '通信できませんでした', 'network')
	} finally {
		clearTimeout(timer)
	}

	if (!res.ok) {
		let message = '処理できませんでした'
		let code = ''
		try {
			const j = (await res.json()) as { error?: string; message?: string }
			if (typeof j.message === 'string') message = j.message
			if (typeof j.error === 'string') code = j.error
		} catch {
			/* 無視 */
		}
		throw new ApiError(res.status, message, code)
	}
	return (await res.json()) as T
}

/** JSONを POST するときの設定。 */
export const postJson = (body: unknown): RequestInit => ({
	method: 'POST',
	headers: { 'Content-Type': 'application/json' },
	body: JSON.stringify(body),
})
