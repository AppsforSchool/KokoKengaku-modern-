import { AutoRouter, error, type IRequest } from 'itty-router'
import { verifyFirebaseIdToken } from './firebaseAuth'
import { deleteNotice, listNotices, listSentNotices, markNoticesSeen, sendNotice } from './notices'

// ★ 高校見学（KokoKengaku）専用のWorker。いまの窓口は、「お知らせ」だけ。
//   T-each の Worker（t-each-api）とは別物（保存先も、窓口も、別）。

export interface Env {
	/** Firebaseのプロジェクトid（wrangler.toml の [vars]） */
	FIREBASE_PROJECT_ID: string
	/** サービスアカウントの鍵（JSON）。Secretとして登録する（wrangler secret put FIREBASE_SERVICE_ACCOUNT） */
	FIREBASE_SERVICE_ACCOUNT: string
	/** ブラウザからのアクセスを許可する画面のオリジン（カンマ区切り。wrangler.toml の [vars]） */
	ALLOWED_ORIGINS: string
}

const LOGIN_DOMAIN = 'appsforschool.com'

export type Authenticated = { uid: string; userId: string }

/** Authorization: Bearer <FirebaseのIDトークン> を検証し、ユーザーIDを返す。失敗したら null。 */
export async function authenticate(request: Request, env: Env): Promise<Authenticated | null> {
	const m = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')
	if (!m) return null
	const payload = await verifyFirebaseIdToken(m[1], env.FIREBASE_PROJECT_ID)
	if (!payload?.email) return null
	const [local, domain] = payload.email.split('@')
	if (domain !== LOGIN_DOMAIN || !local) return null
	// userId は users_random のドキュメントIDと同じ。クライアントが送ってきたIDは信用せず、検証済みのトークンから決める。
	return { uid: payload.sub, userId: local }
}

type AuthedHandler = (request: IRequest, env: Env, who: Authenticated, ctx: ExecutionContext) => Promise<Response>

/** ログインを検証してから、処理を呼ぶ。検証に失敗したら 401 を返す。 */
const authed =
	(handler: AuthedHandler) =>
	async (request: IRequest, env: Env, ctx: ExecutionContext): Promise<Response> => {
		const who = await authenticate(request, env)
		if (!who) return error(401, { error: 'unauthorized', message: 'ログインが必要です' })
		return handler(request, env, who, ctx)
	}

const router = AutoRouter<IRequest, [env: Env, ctx: ExecutionContext]>({
	catch: (e) => {
		console.error(e)
		return error(500, 'Internal error')
	},
})
	// お知らせ（受信）
	.post('/api/notices', authed(listNotices))
	.post('/api/notices/seen', authed(markNoticesSeen))
	// お知らせ（管理者だけ。管理者かどうかは、各処理の中で users_random の isAdmin を確認する）
	.post('/api/admin/notices/send', authed(sendNotice))
	.post('/api/admin/notices', authed(listSentNotices))
	.post('/api/admin/notices/:id/delete', authed(deleteNotice))
	.all('*', () => error(404, 'Not found'))

// ---- CORS（画面とWorkerが別のオリジンのため必要） ----
function corsHeaders(request: Request, env: Env): Record<string, string> {
	const origin = request.headers.get('Origin')
	const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim())
	if (!origin || !allowed.includes(origin)) return {}
	return {
		'Access-Control-Allow-Origin': origin,
		'Access-Control-Allow-Headers': 'Authorization, Content-Type',
		'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
		'Access-Control-Max-Age': '86400',
		Vary: 'Origin',
	}
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		if (request.method === 'OPTIONS') {
			return new Response(null, { status: 204, headers: corsHeaders(request, env) })
		}
		const res = await router.fetch(request, env, ctx)
		const headers = new Headers(res.headers)
		for (const [k, v] of Object.entries(corsHeaders(request, env))) headers.set(k, v)
		return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
	},
}
