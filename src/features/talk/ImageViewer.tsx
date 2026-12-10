import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'

// ★ 画像ビューアー（【SPAで追加した機能】ユーザー指示）。メッセージの画像をタップすると、画面いっぱいに表示する。
//   ブラウザの全画面表示（Fullscreen API）ではなく、アプリの画面の上に、画面いっぱいに重ねて出す。
//   ・拡大・縮小：2本指のピンチ（スマホ）／マウスのホイール・トラックパッドのピンチ／「＋」「−」ボタン／キーボードの「+」「-」「0」。
//   ・ダブルタップ（ダブルクリック）：拡大（2.5倍）↔ 元の大きさ。
//   ・拡大中は、ドラッグで移動できる（画像が、画面から出すぎないように、端で止まる）。
//   ・閉じる：右上の「×」／画像の外側の黒い部分をタップ（見えている画像の範囲で判定）／Escキー。
//   ・画像は、画面に収まるように（縦横比のまま）表示する。小さい画像は、拡大して、画面いっぱいに出す。
//   ・大きさ・位置は、DOMに直接反映する（ジェスチャー中に、再描画しないため）。

const MIN_SCALE = 1
const MAX_SCALE = 8
const DOUBLE_TAP_SCALE = 2.5
const BUTTON_STEP = 1.5
const TAP_MOVE_LIMIT = 6 // これ以上動いたら、タップではなく、ドラッグ（px）
const DOUBLE_TAP_MS = 300
const DOUBLE_TAP_DISTANCE = 30

interface Props {
	/** 表示する画像のURL。null のときは、何も出さない。 */
	src: string | null
	onClose: () => void
}

interface Point {
	x: number
	y: number
}

export function ImageViewer({ src, onClose }: Props) {
	const stageRef = useRef<HTMLDivElement>(null)
	const imgRef = useRef<HTMLImageElement>(null)
	const view = useRef({ scale: 1, x: 0, y: 0 }) // 倍率と、画面の中心からのずれ
	const pointers = useRef<Map<number, Point>>(new Map())
	const drag = useRef<{ startX: number; startY: number; x0: number; y0: number } | null>(null)
	const pinch = useRef<{ d0: number; s0: number; mid0: Point; x0: number; y0: number } | null>(null)
	const moved = useRef(false)
	const lastTap = useRef<{ time: number; x: number; y: number } | null>(null)
	const animTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
	const onCloseRef = useRef(onClose)
	onCloseRef.current = onClose

	const apply = useCallback(() => {
		const img = imgRef.current
		if (!img) return
		const { scale, x, y } = view.current
		img.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
		const stage = stageRef.current
		if (stage) stage.style.cursor = scale > 1 ? 'grab' : 'default'
	}, [])

	/** 倍率が1のときの、画面に収まるように表示された画像の、実際の大きさ（画像の枠は、画面いっぱい。中の画像は、縦横比のまま、収まるように表示）。 */
	const displayedSize = useCallback((): { w: number; h: number } => {
		const stage = stageRef.current
		const img = imgRef.current
		if (!stage) return { w: 0, h: 0 }
		const sw = stage.clientWidth
		const sh = stage.clientHeight
		const nw = img && img.naturalWidth > 0 ? img.naturalWidth : sw
		const nh = img && img.naturalHeight > 0 ? img.naturalHeight : sh
		const fit = Math.min(sw / nw, sh / nh)
		return { w: nw * fit, h: nh * fit }
	}, [])

	/** 倍率の範囲と、画像が画面から出すぎない範囲に、収める。 */
	const clamp = useCallback(() => {
		const stage = stageRef.current
		const img = imgRef.current
		const v = view.current
		v.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale))
		if (!stage || !img) return
		const size = displayedSize()
		const maxX = Math.max(0, (size.w * v.scale - stage.clientWidth) / 2)
		const maxY = Math.max(0, (size.h * v.scale - stage.clientHeight) / 2)
		v.x = Math.min(maxX, Math.max(-maxX, v.x))
		v.y = Math.min(maxY, Math.max(-maxY, v.y))
		if (v.scale <= MIN_SCALE) {
			v.x = 0
			v.y = 0
		}
	}, [displayedSize])

	/** 画面の中心を原点にした座標（px, py）が、動かないように、倍率を変える。 */
	const zoomAt = useCallback(
		(newScale: number, px: number, py: number) => {
			const v = view.current
			const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, newScale))
			const ratio = next / v.scale
			v.x = px - (px - v.x) * ratio
			v.y = py - (py - v.y) * ratio
			v.scale = next
			clamp()
			apply()
		},
		[apply, clamp],
	)

	/** ボタン・ダブルタップのときだけ、動きをなめらかにする（ジェスチャー中は、指に、すぐ追従させる）。 */
	const animate = useCallback(() => {
		const img = imgRef.current
		if (!img) return
		img.classList.add('is-animating')
		if (animTimer.current) clearTimeout(animTimer.current)
		animTimer.current = setTimeout(() => img.classList.remove('is-animating'), 220)
	}, [])

	const toCenterPoint = (clientX: number, clientY: number): Point => {
		const rect = stageRef.current!.getBoundingClientRect()
		return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 }
	}

	const zoomBy = useCallback(
		(factor: number) => {
			animate()
			zoomAt(view.current.scale * factor, 0, 0)
		},
		[animate, zoomAt],
	)

	const resetView = useCallback(() => {
		view.current = { scale: 1, x: 0, y: 0 }
		apply()
	}, [apply])

	// 開くたびに、元の大きさに戻す。開いている間は、背景の画面が、スクロールしないようにする
	useEffect(() => {
		if (!src) return
		resetView()
		pointers.current.clear()
		drag.current = null
		pinch.current = null
		lastTap.current = null
		const root = document.documentElement
		const previousOverflow = root.style.overflow
		root.style.overflow = 'hidden'
		return () => {
			root.style.overflow = previousOverflow
		}
	}, [src, resetView])

	// キーボード：Esc＝閉じる、+／-＝拡大・縮小、0＝元の大きさ
	useEffect(() => {
		if (!src) return
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') onCloseRef.current()
			else if (e.key === '+' || e.key === '=') zoomBy(BUTTON_STEP)
			else if (e.key === '-') zoomBy(1 / BUTTON_STEP)
			else if (e.key === '0') {
				animate()
				resetView()
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [src, zoomBy, animate, resetView])

	// 画面の大きさ（向き）が変わったら、位置を収め直す
	useEffect(() => {
		if (!src) return
		const onResize = () => {
			clamp()
			apply()
		}
		window.addEventListener('resize', onResize)
		return () => window.removeEventListener('resize', onResize)
	}, [src, clamp, apply])

	// マウスのホイール・トラックパッドのピンチ（ページが動かないように、passive: false で受ける）
	useEffect(() => {
		const stage = stageRef.current
		if (!src || !stage) return
		const onWheel = (e: WheelEvent) => {
			e.preventDefault()
			const p = toCenterPoint(e.clientX, e.clientY)
			const speed = e.ctrlKey ? 0.01 : 0.0015
			zoomAt(view.current.scale * Math.exp(-e.deltaY * speed), p.x, p.y)
		}
		stage.addEventListener('wheel', onWheel, { passive: false })
		return () => stage.removeEventListener('wheel', onWheel)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [src, zoomAt])

	const startDrag = (point: Point) => {
		drag.current = { startX: point.x, startY: point.y, x0: view.current.x, y0: view.current.y }
	}

	const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		try {
			e.currentTarget.setPointerCapture(e.pointerId)
		} catch {
			/* キャプチャできなくても、動く */
		}
		pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
		if (pointers.current.size === 1) {
			moved.current = false
			startDrag({ x: e.clientX, y: e.clientY })
		} else if (pointers.current.size === 2) {
			const [a, b] = Array.from<Point>(pointers.current.values())
			pinch.current = {
				d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
				s0: view.current.scale,
				mid0: toCenterPoint((a.x + b.x) / 2, (a.y + b.y) / 2),
				x0: view.current.x,
				y0: view.current.y,
			}
			drag.current = null
			moved.current = true // 2本指の操作は、タップとして扱わない
			lastTap.current = null
		}
	}

	const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (!pointers.current.has(e.pointerId)) return
		pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

		if (pointers.current.size >= 2 && pinch.current) {
			const [a, b] = Array.from<Point>(pointers.current.values())
			const d = Math.hypot(a.x - b.x, a.y - b.y)
			const mid = toCenterPoint((a.x + b.x) / 2, (a.y + b.y) / 2)
			const p = pinch.current
			const v = view.current
			const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, p.s0 * (d / p.d0)))
			const ratio = next / p.s0
			// 指の間の1点が、指に付いてくるように。指の間の中心が動いた分も、移動になる
			v.x = mid.x - (p.mid0.x - p.x0) * ratio
			v.y = mid.y - (p.mid0.y - p.y0) * ratio
			v.scale = next
			clamp()
			apply()
			return
		}

		if (pointers.current.size === 1 && drag.current) {
			const dx = e.clientX - drag.current.startX
			const dy = e.clientY - drag.current.startY
			if (Math.hypot(dx, dy) > TAP_MOVE_LIMIT) moved.current = true
			if (view.current.scale > 1) {
				view.current.x = drag.current.x0 + dx
				view.current.y = drag.current.y0 + dy
				clamp()
				apply()
			}
		}
	}

	const endPointer = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
		if (!pointers.current.has(e.pointerId)) return
		pointers.current.delete(e.pointerId)
		pinch.current = null

		if (pointers.current.size === 1) {
			// 2本指から、1本指に戻った：残っている指で、続けて移動できるようにする
			const rest = Array.from<Point>(pointers.current.values())[0]
			startDrag(rest)
			return
		}
		if (pointers.current.size > 0) return

		drag.current = null
		if (cancelled || moved.current) return

		// ---- タップ ----
		// 画像の外側（黒い部分）のタップ：閉じる
		const tapPoint = toCenterPoint(e.clientX, e.clientY)
		const size = displayedSize()
		const v = view.current
		const insideImage = Math.abs(tapPoint.x - v.x) <= (size.w * v.scale) / 2 && Math.abs(tapPoint.y - v.y) <= (size.h * v.scale) / 2
		if (!insideImage) {
			onCloseRef.current()
			return
		}
		const now = Date.now()
		const previous = lastTap.current
		if (previous && now - previous.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - previous.x, e.clientY - previous.y) < DOUBLE_TAP_DISTANCE) {
			// ダブルタップ：拡大 ↔ 元の大きさ
			lastTap.current = null
			animate()
			if (view.current.scale > 1.01) {
				resetView()
			} else {
				const p = toCenterPoint(e.clientX, e.clientY)
				zoomAt(DOUBLE_TAP_SCALE, p.x, p.y)
			}
			return
		}
		lastTap.current = { time: now, x: e.clientX, y: e.clientY }
	}

	if (!src) return null

	return (
		<div id="image-viewer" className="image-viewer" role="dialog" aria-modal="true" aria-label="画像の表示">
			<div
				ref={stageRef}
				className="image-viewer-stage"
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={(e) => endPointer(e, false)}
				onPointerCancel={(e) => endPointer(e, true)}
			>
				<img
					ref={imgRef}
					className="image-viewer-img"
					src={src}
					alt="送信された画像"
					draggable={false}
					onLoad={() => {
						clamp()
						apply()
					}}
				/>
			</div>
			<button id="image-viewer-close" className="image-viewer-close" type="button" aria-label="閉じる" onClick={() => onCloseRef.current()}>
				&times;
			</button>
			<div className="image-viewer-controls">
				{/* 「−」「＋」は、文字（フォント）ではなく、線で描く（文字の「+」は、縦棒が長く見えるため。縦横の長さを、同じにする） */}
				<button id="image-viewer-zoom-out" type="button" aria-label="縮小" onClick={() => zoomBy(1 / BUTTON_STEP)}>
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
						<path d="M5 12h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
					</svg>
				</button>
				<button id="image-viewer-zoom-in" type="button" aria-label="拡大" onClick={() => zoomBy(BUTTON_STEP)}>
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
						<path d="M5 12h14M12 5v14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
					</svg>
				</button>
			</div>
		</div>
	)
}
